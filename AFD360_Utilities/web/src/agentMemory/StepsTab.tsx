import { useEffect, useMemo, useState } from "react";
import { Activity, BookOpen, Brain, CheckCircle2, ChevronDown, ChevronRight, Circle, Loader2, PenLine, RefreshCw, Zap } from "lucide-react";
import { secs } from "../chat/TurnStats";
import { WireDetail } from "../chat/WirePanel";
import type { MemoryItem } from "../../../shared/agentMemory";
import { shownTurn } from "../../../shared/memoryDemo";
import { sessionExtractions, type Extraction, type StoryKind, type StoryStep, type TurnStory } from "../../../shared/memoryStory";
import type { WireEntry } from "../../../shared/types";
import type { Arrival } from "./AgentMemoryModule";

const EXTRACT_BAR_MS = 60_000; // extraction usually lands within a minute; the bar fills over that

const mss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const MARKERS: Record<StoryKind, { icon: React.ReactNode; tone: string }> = {
  read: { icon: <BookOpen size={15} />, tone: "bg-ok/15 text-ok" },
  write: { icon: <PenLine size={15} />, tone: "bg-sent-chip text-sent-ink" },
  action: { icon: <Zap size={15} />, tone: "bg-sent-chip text-sent-ink" },
  approval: { icon: <CheckCircle2 size={15} />, tone: "bg-ok/15 text-ok" },
  call: { icon: <Activity size={15} />, tone: "bg-tint text-ink-2" },
  other: { icon: <Circle size={13} />, tone: "bg-tint text-ink-3" },
};
const RUNNING = "bg-recv text-recv-ink";

// What happened on each turn, in order: the call, the agent's steps, and the memory the note became.
export function StepsTab({
  sessions,
  wire,
  arrivals,
  memories,
  onRefresh,
  guide,
}: {
  sessions: TurnStory[][]; // every conversation this session, the shown one last, so each memory goes to one note
  wire: WireEntry[];
  arrivals: Arrival[];
  memories: MemoryItem[];
  onRefresh: () => void;
  guide: React.ReactNode; // the scenario card, above the turns
}) {
  const [now, setNow] = useState(() => Date.now());
  const stories = sessions.at(-1) ?? [];
  const found = useMemo(() => sessionExtractions(sessions, arrivals, now).at(-1) ?? [], [sessions, arrivals, now]);
  const running = found.some((x) => x.state === "running");
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const greeting = stories.find((t) => t.greeting)?.turn ?? null;
  return (
    <div className="space-y-6 px-5 pb-5">
      {guide}
      {!stories.length && <p className="px-1 text-sm text-ink-2">Start the conversation to see each turn's steps: what the agent read, did and saved.</p>}
      {stories.map((t) => (
        <section key={t.turn} aria-label={t.greeting ? "Conversation started" : `Turn ${shownTurn(t.turn, greeting)}`}>
          <h3 className="mb-3 text-[15px] font-semibold leading-snug text-ink">{t.greeting ? "Conversation started" : `“${t.said || "…"}”`}</h3>
          <ol className="relative space-y-1 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-px before:bg-line">
            {t.steps.map((s) => (
              <Step key={s.id} step={s} entry={s.wireId ? wire.find((w) => w.id === s.wireId) : undefined} />
            ))}
            {t.wrote && <ExtractionStep x={found.find((x) => x.turn === t.turn)} memories={memories} onRefresh={onRefresh} />}
          </ol>
        </section>
      ))}
    </div>
  );
}

function Step({ step: s, entry }: { step: StoryStep; entry?: WireEntry }) {
  const [open, setOpen] = useState(false);
  const pending = s.durationMs === null && s.kind !== "approval" && !s.stopped;
  const m = MARKERS[s.kind];
  const facts = s.kind === "call" ? [entry?.error ? "Error" : String(s.status ?? "…"), secs(s.durationMs)] : s.kind === "approval" ? [ANSWER[s.answer ?? "pending"]] : [secs(s.durationMs)];
  const hasDetail = s.kind === "call" ? Boolean(entry) : Boolean(s.events?.length);
  return (
    <li className="relative">
      <button
        onClick={() => setOpen(!open)}
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
        className="grid w-full grid-cols-[32px_minmax(0,1fr)_auto_16px] items-start gap-3 rounded-xl px-0 py-1.5 text-left enabled:hover:bg-tint/60"
      >
        <span aria-hidden className={`relative grid size-8 place-items-center rounded-full ${pending ? RUNNING : m.tone}`}>
          {pending ? <Loader2 size={15} className="animate-spin" /> : m.icon}
        </span>
        <span className="min-w-0 pt-1.5">
          <span className="block text-sm font-medium text-ink">{s.title}</span>
          {s.pack && <span className="mt-0.5 block truncate font-mono text-xs text-ink-3">{s.pack}</span>}
          {s.inputs?.length ? (
            <span className="mt-1 block space-y-0.5 font-mono text-xs text-ink-2">
              {s.inputs.map((i) => (
                <span key={i.label} className="block truncate" title={`${i.label}: ${i.value}`}>
                  <span className="text-ink-3">{i.label}:</span> {i.value}
                </span>
              ))}
            </span>
          ) : null}
        </span>
        <span className={`whitespace-nowrap pt-2 text-right font-mono text-xs ${s.answer === "declined" || entry?.error ? "text-err" : "text-ink-3"}`}>{facts.join("  ")}</span>
        <span aria-hidden className="pt-2 text-ink-3">{hasDetail && (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}</span>
      </button>
      {open && (
        <div className="mb-2 ml-11 overflow-hidden rounded-xl bg-ground text-sm">
          {s.kind === "call" && entry ? (
            <WireDetail entry={entry} />
          ) : (
            <pre className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed text-ink-2">{JSON.stringify(s.events, null, 2)}</pre>
          )}
        </div>
      )}
    </li>
  );
}

const ANSWER = { approved: "Approved", declined: "Declined", skipped: "Not answered", pending: "Waiting" } as const;

// The note the agent saved becoming a memory: about a minute, in the background.
function ExtractionStep({ x, memories, onRefresh }: { x?: Extraction; memories: MemoryItem[]; onRefresh: () => void }) {
  if (!x) return null;
  const done = x.state === "done";
  const stalled = x.state === "stalled";
  const memory = done ? memories.find((m) => m.memoryId === x.memoryId) : undefined;
  const share = done ? 100 : Math.min(100, (x.elapsedMs / EXTRACT_BAR_MS) * 100);
  return (
    <li className="relative grid grid-cols-[32px_minmax(0,1fr)_auto_16px] items-start gap-3 py-1.5">
      <span aria-hidden className={`grid size-8 place-items-center rounded-full ${done ? "bg-ok/15 text-ok" : stalled ? "bg-tint text-ink-3" : RUNNING}`}>
        <Brain size={15} />
      </span>
      <div className="min-w-0 pt-1.5">
        <p className="text-sm font-medium text-ink">{done ? "Became a memory" : stalled ? "Still no memory" : "Turning the note into a memory"}</p>
        {!stalled && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-tint" role="progressbar" aria-label="Memory extraction" aria-valuenow={Math.round(share)} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${done ? "bg-ok" : "bg-recv-ink/60"}`} style={{ width: `${share}%` }} />
          </div>
        )}
        {done && memory && <p className="memory-fade-in mt-2 rounded-xl bg-ground px-3 py-2 text-sm leading-relaxed text-ink">{memory.content}</p>}
        {stalled && (
          <button onClick={onRefresh} className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-tint px-3 py-1 text-xs font-medium text-ink-2 hover:text-ink">
            <RefreshCw size={12} /> Refresh
          </button>
        )}
      </div>
      <span className="whitespace-nowrap pt-2 text-right font-mono text-xs text-ink-3">{mss(x.elapsedMs)}</span>
      <span />
    </li>
  );
}
