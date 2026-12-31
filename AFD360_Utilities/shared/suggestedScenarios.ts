import { CONTEXT_PACKS } from "./memoryDemo.ts";
import type { ContextItem, MemoryItem } from "./agentMemory.ts";

// Suggested scenarios: the app reads one customer's memories and all 9 context packs, hands them to the
// AFD360_Suggest_Scenarios prompt template as one text corpus, and keeps only the scenarios whose evidence
// points at something that corpus actually held.

export type EvidenceRef = { kind: "memory"; id: string; label: string } | { kind: "pack"; pack: string; record: string; label: string };

export interface CustomerScenario {
  id: string;
  title: string;
  // Null when the scenario rests on an existing memory, so there's nothing to plant first.
  earlier: string | null;
  today: string;
  packs: string[];
  lookFor: string;
  cumulus: string;
  claude: string;
  evidence: EvidenceRef[];
}

export interface BankerScenario {
  id: string;
  title: string;
  cumulus: string;
  claude: string;
  packs: string[];
  lookFor: string;
  evidence: EvidenceRef[];
}

export interface SuggestionSet {
  orgId: string;
  customerId: string;
  customerName: string;
  createdAt: string;
  customer: CustomerScenario[];
  banker: BankerScenario[];
  gaps: string[];
  trimmed: boolean;
}

export type PackRead = { pack: string; status: "ok" | "empty" | "failed"; items: ContextItem[]; error?: string };

export interface Corpus {
  text: string;
  memoryIds: Set<string>;
  // Each pack's text exactly as the template saw it, after trimming; the evidence check searches it.
  packText: Map<string, string>;
  gaps: string[];
  trimmed: boolean;
  hasFacts: boolean;
}

export const CUSTOMER_PACK_NAMES = CONTEXT_PACKS.filter((p) => p.audience === "customer").map((p) => p.name);
export const BANKER_PACK_NAMES = CONTEXT_PACKS.filter((p) => p.audience === "banker").map((p) => p.name);
export const MEMORY_CAP = 50;
export const ROWS_PER_NEED = 15;
export const PACK_CHAR_CAP = 12000;
export const MAX_CUSTOMER = 5;
export const MAX_BANKER = 3;

const TABLE_HEADER = /^\w+\[\d+\]\{/;

const memoryDate = (m: MemoryItem) => {
  const d = (m.metadata as { created_date?: unknown } | undefined)?.created_date;
  return typeof d === "string" ? d : "";
};

// Keeps a TOON-style table's header and its first rows; packs list their records newest first.
function trimItem(text: string): { text: string; cut: boolean } {
  const lines = text.split("\n");
  if (!TABLE_HEADER.test(lines[0] ?? "")) return { text, cut: false };
  const rows = lines.slice(1);
  if (rows.length <= ROWS_PER_NEED) return { text, cut: false };
  return { text: [lines[0], ...rows.slice(0, ROWS_PER_NEED)].join("\n"), cut: true };
}

function capChars(text: string): { text: string; cut: boolean } {
  if (text.length <= PACK_CHAR_CAP) return { text, cut: false };
  const head = text.slice(0, PACK_CHAR_CAP);
  const end = head.lastIndexOf("\n");
  return { text: end > 0 ? head.slice(0, end) : head, cut: true };
}

export function buildCorpus(input: { name: string; id: string; today: string; memories: MemoryItem[] | null; packs: PackRead[] }): Corpus {
  const gaps: string[] = [];
  const noData: string[] = [];
  let trimmed = false;
  const out = [`Customer: ${input.name} (account ID ${input.id})`, `Today: ${input.today}`, ""];

  const memoryIds = new Set<string>();
  if (input.memories === null) {
    gaps.push("Memories didn't load");
    noData.push("- Memories: failed to load");
  } else {
    const sorted = [...input.memories].sort((a, b) => memoryDate(b).localeCompare(memoryDate(a)));
    const kept = sorted.slice(0, MEMORY_CAP);
    if (sorted.length > kept.length) trimmed = true;
    out.push(`## Memories (${kept.length})`);
    if (!kept.length) out.push("No memories.");
    for (const m of kept) {
      memoryIds.add(m.memoryId);
      out.push(`[memory ${m.memoryId}] ${memoryDate(m).slice(0, 10) || "undated"}: ${m.content.replace(/\s+/g, " ").trim()}`);
    }
    out.push("");
  }

  const packText = new Map<string, string>();
  for (const p of input.packs) {
    const parts = p.status === "ok" ? p.items.filter((i) => i.text.trim()) : [];
    if (p.status === "failed") {
      gaps.push(`${p.pack} didn't respond`);
      noData.push(`- ${p.pack}: failed to load`);
      continue;
    }
    if (!parts.length) {
      gaps.push(`${p.pack} had no data`);
      noData.push(`- ${p.pack}: returned no records`);
      continue;
    }
    const items = parts.map((i) => trimItem(i.text));
    const joined = capChars(items.map((i) => i.text).join("\n\n"));
    if (joined.cut || items.some((i) => i.cut)) trimmed = true;
    packText.set(p.pack, joined.text);
    const audience = BANKER_PACK_NAMES.includes(p.pack) ? "banker" : "customer";
    out.push(`## ${p.pack} (${audience} pack)`, joined.text, "");
  }

  if (noData.length) out.push("## Sources with no data", "These failed or were empty. Don't read them as the customer having none.", ...noData, "");

  return { text: out.join("\n").trimEnd(), memoryIds, packText, gaps, trimmed, hasFacts: memoryIds.size > 0 || packText.size > 0 };
}

// The template is asked for bare JSON, but models sometimes fence it or add a sentence around it.
export function parseSuggestions(text: string): { customer: unknown[]; banker: unknown[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let parsed: unknown;
  try {
    parsed = start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : undefined;
  } catch {
    parsed = undefined;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("the template's reply wasn't valid JSON");
  const r = parsed as { customerScenarios?: unknown; bankerScenarios?: unknown };
  return { customer: Array.isArray(r.customerScenarios) ? r.customerScenarios : [], banker: Array.isArray(r.bankerScenarios) ? r.bankerScenarios : [] };
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

// One reference, if it points at something this click's corpus held; undefined otherwise.
function readRef(v: unknown, corpus: Corpus): EvidenceRef | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  const memoryId = str(r.memoryId);
  if (memoryId) return corpus.memoryIds.has(memoryId) ? { kind: "memory", id: memoryId, label: str(r.label) || memoryId } : undefined;
  const pack = str(r.pack);
  const record = str(r.record);
  if (!pack || record.length < 3) return undefined;
  const text = corpus.packText.get(pack);
  if (!text || !inOneRow(record, text)) return undefined;
  return { kind: "pack", pack, record, label: str(r.label) || record };
}

// A record is found when it appears in one data row as written, or when every value it names does: models often
// cite "field__c: value" pairs or a few columns of a row rather than one identifier. Header lines don't count,
// so field names alone never match.
function inOneRow(record: string, text: string): boolean {
  const rows = text.toLowerCase().split("\n").filter((line) => !TABLE_HEADER.test(line.trim()));
  const whole = record.toLowerCase();
  if (rows.some((row) => row.includes(whole))) return true;
  const values = whole
    .split(/[,;]/)
    .map((part) => part.trim().match(/^[a-z_][\w .]*?:\s+(.+)$/)?.[1] ?? part.trim())
    .map((v) => v.trim())
    .filter((v) => v && !v.endsWith(":"));
  if (!values.some((v) => v.length >= 3)) return false;
  return rows.some((row) => values.every((v) => row.includes(v)));
}

function readCommon(v: unknown, corpus: Corpus) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const r = v as Record<string, unknown>;
  const title = str(r.title);
  const cumulus = str(r.cumulus);
  const claude = str(r.claude);
  const list = Array.isArray(r.evidence) ? r.evidence : [];
  if (!title || !cumulus || !claude || !list.length) return undefined;
  const evidence = list.map((e) => readRef(e, corpus));
  if (evidence.some((e) => !e)) return undefined;
  const packs = (Array.isArray(r.packs) ? r.packs : []).map(str).filter((p) => CUSTOMER_PACK_NAMES.includes(p) || BANKER_PACK_NAMES.includes(p));
  return { r, title, cumulus, claude, packs, lookFor: str(r.lookFor), evidence: evidence as EvidenceRef[] };
}

const citesBankerPack = (packs: string[], evidence: EvidenceRef[]) =>
  packs.some((p) => BANKER_PACK_NAMES.includes(p)) || evidence.some((e) => e.kind === "pack" && BANKER_PACK_NAMES.includes(e.pack));

export function checkEvidence(raw: { customer: unknown[]; banker: unknown[] }, corpus: Corpus): { customer: CustomerScenario[]; banker: BankerScenario[] } {
  const customer: CustomerScenario[] = [];
  for (const v of raw.customer) {
    if (customer.length >= MAX_CUSTOMER) break;
    const c = readCommon(v, corpus);
    if (!c) continue;
    const today = str(c.r.today);
    const earlier = str(c.r.earlier) || null;
    if (!today || citesBankerPack(c.packs, c.evidence)) continue;
    if (earlier === null && !c.evidence.some((e) => e.kind === "memory")) continue;
    customer.push({ id: `c${customer.length + 1}`, title: c.title, earlier, today, packs: c.packs, lookFor: c.lookFor, cumulus: c.cumulus, claude: c.claude, evidence: c.evidence });
  }
  const banker: BankerScenario[] = [];
  for (const v of raw.banker) {
    if (banker.length >= MAX_BANKER) break;
    const c = readCommon(v, corpus);
    if (!c) continue;
    banker.push({ id: `b${banker.length + 1}`, title: c.title, cumulus: c.cumulus, claude: c.claude, packs: c.packs, lookFor: c.lookFor, evidence: c.evidence });
  }
  return { customer, banker };
}

export function evidenceLine(refs: EvidenceRef[]): string {
  return refs.map((e) => (e.kind === "memory" ? `Memory: ${e.label}` : `${e.pack}: ${e.label}`)).join(" · ");
}

// The memory a scenario without an Earlier line rests on; the Steps checklist shows it as already done.
export function memoryRef(s: CustomerScenario): EvidenceRef | undefined {
  return s.earlier === null ? s.evidence.find((e) => e.kind === "memory") : undefined;
}
