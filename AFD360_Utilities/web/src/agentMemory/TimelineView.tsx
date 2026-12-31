import { useEffect, useMemo, useState } from "react";
import { Activity, Bot, ChevronRight, Database, Loader2, User, Brain } from "lucide-react";
import { extractions, type TurnStory } from "../../../shared/memoryStory";
import { timelineColumns, type Lane, type MemorySession, type TimelineCell } from "../../../shared/memoryTimeline";
import type { Arrival } from "./AgentMemoryModule";

const LANES: { lane: Lane; icon: React.ReactNode; row?: string }[] = [
  { lane: "customer", icon: <User size={15} />, row: "bg-[#F7F9FF]" },
  { lane: "agent", icon: <Bot size={15} /> },
  { lane: "salesforce", icon: <Database size={15} /> },
  { lane: "memory", icon: <Brain size={15} />, row: "bg-[#FFFAF0]" },
  { lane: "wire", icon: <Activity size={15} /> },
];

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Every turn of this session's conversations, one column each, with who did what in lanes.
export function TimelineView({
  sessions,
  stories,
  arrivals,
  first,
  agentLabel,
  onCalls,
}: {
  sessions: MemorySession[];
  stories: TurnStory[][];
  arrivals: Arrival[];
  first: string;
  agentLabel: string;
  onCalls: (session: number, turn: number) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const found = useMemo(() => stories.map((st) => extractions(st, arrivals, now)), [stories, arrivals, now]);
  const running = found.some((xs) => xs.some((x) => x.state === "running"));
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const arrivalsAt = useMemo(() => Object.fromEntries(arrivals.map((a) => [a.memoryId, a.at])), [arrivals]);
  const columns = useMemo(
    () => timelineColumns(sessions.map((s, i) => ({ stories: stories[i] ?? [], wire: s.wire, startedAt: s.startedAt })), found, arrivalsAt),
    [sessions, stories, found, arrivalsAt],
  );

  const labels: Record<Lane, [string, string]> = {
    customer: [first, "Customer"],
    agent: ["Agent", agentLabel],
    salesforce: ["Salesforce", "Records"],
    memory: ["Agent Memory", "Customer notes"],
    wire: ["Wire", `${columns.reduce((n, c) => n + c.calls, 0)} calls`],
  };

  if (!columns.length)
    return (
      <section aria-label="Timeline" className="grid min-h-0 flex-1 place-items-center rounded-[24px] bg-surface shadow-[var(--shadow-soft)]">
        <p className="text-sm text-ink-2">Send a message to start the timeline.</p>
      </section>
    );

  const brk = (i: number) => (columns[i]?.newConversation ? "border-l border-dashed border-ink-3" : "");
  return (
    <section aria-label="Timeline" className="min-h-0 flex-1 overflow-auto rounded-[24px] bg-surface shadow-[var(--shadow-soft)]">
      <div className="grid" style={{ gridTemplateColumns: `168px repeat(${columns.length}, minmax(220px, 1fr))` }}>
        <div className="sticky left-0 z-10 border-b border-line bg-surface" />
        {columns.map((c, i) => (
          <div key={`h${c.session}-${c.turn}`} className={`flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap border-b border-line px-4 py-3 text-[13px] font-semibold text-ink-2 ${brk(i)}`}>
            Turn {c.turn} <span className="font-normal text-ink-3">{hhmm(c.at)}</span>
            {c.newConversation && <span className="ml-auto rounded-full bg-action px-2.5 py-0.5 text-xs font-semibold text-action-ink">New conversation</span>}
          </div>
        ))}

        {LANES.map(({ lane, icon, row = "" }) => (
          <div key={lane} className="contents">
            <div className={`sticky left-0 z-10 flex items-start gap-2.5 px-4 py-3 ${row || "bg-surface"} ${lane === "wire" ? "border-t border-line" : ""}`}>
              <span className="grid size-[30px] flex-none place-items-center rounded-full bg-tint text-ink-2">{icon}</span>
              <span className="min-w-0 text-sm font-semibold text-ink">
                {labels[lane][0]}
                <small className="block truncate text-xs font-normal text-ink-3">{labels[lane][1]}</small>
              </span>
            </div>
            {columns.map((c, i) => (
              <div key={`${lane}${c.session}-${c.turn}`} className={`min-w-0 px-4 py-3 ${row} ${brk(i)} ${lane === "wire" ? "border-t border-line" : ""}`}>
                {lane === "wire" ? (
                  <button onClick={() => onCalls(c.session, c.turn)} className="inline-flex items-center gap-0.5 text-xs font-semibold text-action hover:underline">
                    {c.calls} call{c.calls === 1 ? "" : "s"}
                    <ChevronRight size={14} aria-hidden />
                  </button>
                ) : (
                  <Cells lane={lane} cells={c.cells.filter((x) => x.lane === lane)} />
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Cells({ lane, cells }: { lane: Lane; cells: TimelineCell[] }) {
  if (!cells.length) return lane === "salesforce" ? <p className="text-sm text-ink-3">Nothing changed</p> : null;
  return (
    <div className="space-y-2.5">
      {cells.map((c) => (
        <Cell key={c.title} lane={lane} cell={c} />
      ))}
    </div>
  );
}

function Cell({ lane, cell }: { lane: Lane; cell: TimelineCell }) {
  if (lane === "customer")
    return <span className="inline-block rounded-[16px_16px_6px_16px] bg-action px-3 py-2 text-sm text-action-ink">{cell.title}</span>;
  return (
    <div className="flex items-start gap-2.5">
      {cell.pending && <Loader2 size={15} className="mt-0.5 flex-none animate-spin text-ink-3 motion-reduce:animate-none" aria-hidden />}
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{cell.title}</p>
        {cell.detail && <p className="text-[13px] text-ink-2">{cell.detail}</p>}
      </div>
    </div>
  );
}
