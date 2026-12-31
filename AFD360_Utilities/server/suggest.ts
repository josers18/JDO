import { CONTEXT_PACKS } from "../shared/memoryDemo.ts";
import type { ContextItem, MemoryItem } from "../shared/agentMemory.ts";
import { buildCorpus, checkEvidence, parseSuggestions, type PackRead, type SuggestionSet } from "../shared/suggestedScenarios.ts";

// One Suggest scenarios click: read the profile, write the corpus, ask the template, keep what the evidence backs.
// Generation is read-only; the readers and the template call are injected so the route owns the Wire.

export interface SuggestDeps {
  readMemories(): Promise<MemoryItem[]>;
  readPack(pack: string): Promise<ContextItem[]>;
  generate(corpus: string): Promise<string>;
  now(): Date;
  readTimeoutMs?: number;
}

// Past this a profile read counts as failed, so one stuck pack can't hold the Suggest button for minutes.
export const READ_TIMEOUT_MS = 45_000;

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no reply in ${Math.round(ms / 1000)} s`)), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

const USABLE = new Set(["SUCCESS", "TRIMMED"]);
const usable = (items: ContextItem[]) => items.filter((i) => i.text.trim() && (i.status === undefined || USABLE.has(i.status)));
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function suggestScenarios(input: { orgId: string; customerId: string; customerName: string }, deps: SuggestDeps): Promise<SuggestionSet> {
  // Memories first: the first Agent Memory call signs in, and the 9 parallel pack reads then reuse that sign-in.
  const ms = deps.readTimeoutMs ?? READ_TIMEOUT_MS;
  const [memories] = await Promise.allSettled([within(deps.readMemories(), ms)]);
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
    memories: memories.status === "fulfilled" ? memories.value : null,
    packs: reads,
  });
  if (!corpus.hasFacts) throw new Error("Nothing in the profile supports a scenario.");

  let text: string;
  try {
    text = await deps.generate(corpus.text);
  } catch (e) {
    throw new Error(`The template didn't respond: ${(e as Error).message}`);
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
