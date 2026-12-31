import { fmt, usageCache, useTurnUsage } from "../chat/TurnStats";
import { storySummary, usageTargets } from "../../../shared/memoryStory";
import type { WireEntry } from "../../../shared/types";
import type { MemoryTab } from "./AgentMemoryModule";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The right-hand panel of Live: what this conversation did, as steps, raw calls, or the customer's memories.
export function BehindTheScenes({
  wire,
  conversationId,
  onWire,
  tab,
  onTab,
  newMemories,
  steps,
  calls,
  memory,
}: {
  wire: WireEntry[];
  conversationId: string | null;
  onWire: (entries: WireEntry[]) => void;
  tab: MemoryTab;
  onTab: (tab: MemoryTab) => void;
  newMemories: number;
  steps: React.ReactNode;
  calls: React.ReactNode;
  memory: React.ReactNode;
}) {
  const s = storySummary(wire, (traceId) => usageCache.get(traceId)?.totalTokens);
  const summary = s.turns
    ? `${plural(s.turns, "turn")} · ${plural(s.calls, "call")} · ${s.tokensPending ? "tokens pending" : `${fmt(s.tokens)} tokens`}`
    : null;
  const tabs: [MemoryTab, string][] = [
    ["steps", "Steps"],
    ["calls", "All calls"],
    ["memory", newMemories ? `Memory ${newMemories}` : "Memory"],
  ];
  return (
    <section aria-label="Behind the scenes" className="flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-surface shadow-[var(--shadow-soft)]">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pb-4 pt-5">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-ink">Behind the scenes</h1>
          {summary && <p className="mt-0.5 font-mono text-xs text-ink-3">{summary}</p>}
        </div>
        <div role="tablist" aria-label="Behind the scenes" className="flex rounded-full bg-line p-1">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              id={`bts-${id}`}
              aria-selected={tab === id}
              aria-controls="bts-panel"
              onClick={() => onTab(id)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${tab === id ? "bg-surface text-ink shadow-[0_1px_2px_rgb(26_29_41/0.08)]" : "text-ink-2 hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {/* All calls looks usage up itself; on the other tabs these keep the summary's tokens coming in. */}
      {conversationId && tab !== "calls" && usageTargets(wire).map((t) => <UsageWatch key={t.traceId} conversationId={conversationId} {...t} onWire={onWire} />)}
      <div id="bts-panel" role="tabpanel" aria-labelledby={`bts-${tab}`} className="min-h-0 flex-1 overflow-y-auto">
        {tab === "steps" ? steps : tab === "calls" ? calls : memory}
      </div>
    </section>
  );
}

const WATCH_USAGE = { everyMs: 10_000, forMs: Infinity, retry: true };

function UsageWatch({ conversationId, traceId, turn, onWire }: { conversationId: string; traceId: string; turn: number; onWire: (entries: WireEntry[]) => void }) {
  useTurnUsage(conversationId, traceId, turn, onWire, WATCH_USAGE);
  return null;
}
