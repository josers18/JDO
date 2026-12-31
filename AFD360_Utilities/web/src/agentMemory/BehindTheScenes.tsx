import { fmt, usageCache, useTurnUsage } from "../chat/TurnStats";
import { storySummary, usageTargets } from "../../../shared/memoryStory";
import type { WireEntry } from "../../../shared/types";
import type { MemoryPanel } from "./AgentMemoryModule";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const toggle = (on: boolean) =>
  `rounded-full px-3.5 py-1.5 text-sm font-medium ${on ? "bg-surface text-ink shadow-[0_1px_2px_rgb(26_29_41/0.08)]" : "text-ink-2 hover:text-ink"}`;

// The Steps column of Live: what this conversation did, turn by turn. All calls and Memory open beside it in the
// side bar, one at a time.
export function BehindTheScenes({
  wire,
  conversationId,
  onWire,
  panel,
  onPanel,
  newMemories,
  greetingTurn,
  children,
}: {
  wire: WireEntry[];
  conversationId: string | null;
  onWire: (entries: WireEntry[]) => void;
  panel: MemoryPanel | null;
  onPanel: (panel: "calls" | "memory") => void;
  newMemories: number;
  greetingTurn: number | null;
  children: React.ReactNode;
}) {
  const s = storySummary(wire, (traceId) => usageCache.get(traceId)?.totalTokens, greetingTurn);
  const summary = s.turns
    ? `${plural(s.turns, "turn")} · ${plural(s.calls, "call")} · ${s.tokensPending ? "tokens pending" : `${fmt(s.tokens)} tokens`}`
    : null;
  return (
    <section aria-label="Behind the scenes" className="flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-surface shadow-[var(--shadow-soft)]">
      <header data-panel-anchor className="flex flex-wrap items-center justify-between gap-3 px-6 pb-4 pt-5">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-ink">Behind the scenes</h1>
          {summary && <p className="mt-0.5 font-mono text-xs text-ink-3">{summary}</p>}
        </div>
        <div className="flex rounded-full bg-line p-1">
          <button aria-pressed={panel === "calls"} onClick={() => onPanel("calls")} className={toggle(panel === "calls")}>
            All calls <span className="tabular-nums text-ink-3">{wire.length}</span>
          </button>
          <button aria-pressed={panel === "memory"} onClick={() => onPanel("memory")} className={toggle(panel === "memory")}>
            Memory{newMemories > 0 && <span className="tabular-nums text-ink-3"> {newMemories}</span>}
          </button>
        </div>
      </header>
      {/* All calls looks usage up itself; while it's closed these keep the summary's tokens coming in. */}
      {conversationId && panel !== "calls" && usageTargets(wire).map((t) => <UsageWatch key={t.traceId} conversationId={conversationId} {...t} onWire={onWire} />)}
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

const WATCH_USAGE = { everyMs: 10_000, forMs: Infinity, retry: true };

function UsageWatch({ conversationId, traceId, turn, onWire }: { conversationId: string; traceId: string; turn: number; onWire: (entries: WireEntry[]) => void }) {
  useTurnUsage(conversationId, traceId, turn, onWire, WATCH_USAGE);
  return null;
}
