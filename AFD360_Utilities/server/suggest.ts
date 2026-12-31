import { CONTEXT_PACKS } from "../shared/memoryDemo.ts";
import type { ContextItem, MemoryItem } from "../shared/agentMemory.ts";
import { buildCorpus, checkEvidence, parseSuggestions, type PackRead, type SuggestionSet } from "../shared/suggestedScenarios.ts";
import { SfError } from "./salesforce.ts";

// One Suggest scenarios click: read the profile, write the corpus, ask the template, keep what the evidence backs.
// Generation is read-only; the readers and the template call are injected so the route owns the Wire.

export interface SuggestDeps {
  readMemoryPage(pageToken?: string): Promise<{ memories: MemoryItem[]; nextPageToken?: string }>;
  readPack(pack: string): Promise<ContextItem[]>;
  generate(corpus: string): Promise<string>;
  now(): Date;
  readTimeoutMs?: number;
}

// Past this a profile read counts as failed, so one stuck pack can't hold the Suggest button for minutes.
export const READ_TIMEOUT_MS = 45_000;
export const MAX_MEMORY_PAGES = 20;

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no reply in ${Math.round(ms / 1000)} s`)), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

// Every memory page, each within the read limit. A page failing after the first keeps what loaded and says so;
// the first page failing means memories didn't load at all.
async function readMemories(deps: SuggestDeps, ms: number): Promise<{ memories: MemoryItem[]; partial: boolean }> {
  const memories: MemoryItem[] = [];
  let token: string | undefined;
  for (let page = 0; page < MAX_MEMORY_PAGES; page++) {
    let r;
    try {
      r = await within(deps.readMemoryPage(token), ms);
    } catch (e) {
      if (page === 0) throw e;
      return { memories, partial: true };
    }
    memories.push(...r.memories);
    token = r.nextPageToken;
    if (!token) break;
  }
  return { memories, partial: false };
}

const USABLE = new Set(["SUCCESS", "TRIMMED"]);
const usable = (items: ContextItem[]) => items.filter((i) => i.text.trim() && (i.status === undefined || USABLE.has(i.status)));
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// A refusal from Salesforce (missing template, no permission) keeps its status, so the route answers 502 and says
// what Salesforce said; a timeout says so; anything else is the template call failing.
function templateError(e: unknown): Error {
  const message = (e as Error)?.message ?? String(e);
  if (e instanceof SfError) return new SfError(`The template call failed (HTTP ${e.status}): ${message}`, e.status, e.body);
  if ((e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError") return new Error("The template didn't reply in time.");
  return new Error(`The template call failed: ${message}`);
}

export async function suggestScenarios(input: { orgId: string; customerId: string; customerName: string }, deps: SuggestDeps): Promise<SuggestionSet> {
  // Memories first: the first Agent Memory call signs in, and the 9 parallel pack reads then reuse that sign-in.
  const ms = deps.readTimeoutMs ?? READ_TIMEOUT_MS;
  const [memories] = await Promise.allSettled([readMemories(deps, ms)]);
  const packs = await Promise.allSettled(CONTEXT_PACKS.map((p) => within(deps.readPack(p.name), ms)));
  const reads: PackRead[] = packs.map((r, i) => {
    const pack = CONTEXT_PACKS[i].name;
    if (r.status === "rejected") return { pack, status: "failed", items: [], error: String((r.reason as Error)?.message ?? r.reason) };
    const items = usable(r.value as ContextItem[]);
    return { pack, status: items.length ? "ok" : "empty", items };
  });
  if (memories.status === "rejected" && reads.every((r) => r.status === "failed")) throw new Error("None of the profile reads worked.");

  const now = deps.now();
  const corpus = buildCorpus({
    name: input.customerName,
    id: input.customerId,
    today: now.toISOString().slice(0, 10),
    memories: memories.status === "fulfilled" ? memories.value.memories : null,
    memoriesPartial: memories.status === "fulfilled" && memories.value.partial,
    packs: reads,
  });
  if (!corpus.hasFacts) throw new Error("Nothing in the profile supports a scenario.");

  let text: string;
  try {
    text = await deps.generate(corpus.text);
  } catch (e) {
    throw templateError(e);
  }
  let raw;
  try {
    raw = parseSuggestions(text);
  } catch (e) {
    throw new Error(sentence((e as Error).message));
  }
  const kept = checkEvidence(raw, corpus);
  if (!kept.customer.length) throw new Error("Nothing in the profile supports a scenario.");
  return {
    orgId: input.orgId,
    customerId: input.customerId,
    customerName: input.customerName,
    createdAt: now.toISOString(),
    customer: kept.customer,
    banker: kept.banker,
    gaps: corpus.gaps,
    trimmed: corpus.trimmed,
  };
}
