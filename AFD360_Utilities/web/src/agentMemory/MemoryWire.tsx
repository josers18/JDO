import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, BookOpen, ChevronRight, Clock, Coins, KeyRound, ListTree, MessageSquare, MessagesSquare, PenLine, PlayCircle, Power, Search, Timer } from "lucide-react";
import { IdRow, fmt, secs, usageCache, useTurnUsage, type UsagePoll } from "../chat/TurnStats";
import { ProviderIcon } from "../chat/ProviderIcon";
import { WireDetail, isError, time } from "../chat/WirePanel";
import { describeWire, groupWire, shownTurn, turnSteps, wireKpis, type RowKind, type WireKpis } from "../../../shared/memoryDemo";
import { streamsByTurn, turnStats } from "../../../shared/turnStats";
import type { WireEntry } from "../../../shared/types";

const ICONS: Record<RowKind, React.ReactNode> = {
  session: <PlayCircle size={15} />,
  message: <MessageSquare size={15} />,
  end: <Power size={15} />,
  usage: <Search size={15} />,
  login: <KeyRound size={15} />,
  conversations: <ListTree size={15} />,
  conversation: <BookOpen size={15} />,
  memories: <BookOpen size={15} />,
  context: <BookOpen size={15} />,
  suggest: <BookOpen size={15} />,
  search: <Search size={15} />,
  other: <ChevronRight size={15} />,
};

// Calls that read what Agent Memory holds; the read/write words are the point of this panel.
const READS = new Set<RowKind>(["conversation", "memories", "context", "suggest", "conversations"]);

export function MemoryWire({
  wire,
  conversationId,
  said,
  extracting,
  onWire,
  scrollToTurn,
  greetingTurn,
}: {
  wire: WireEntry[];
  conversationId: string | null;
  said: Record<number, string>; // turn -> what the customer said
  extracting: boolean;
  onWire: (entries: WireEntry[]) => void;
  scrollToTurn?: number; // set from Timeline's "N calls" link
  greetingTurn: number | null;
}) {
  const groups = useMemo(() => groupWire(wire), [wire]);
  const streams = useMemo(() => streamsByTurn(wire), [wire]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [wire.length]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollToTurn !== undefined) list.current?.querySelector(`[data-turn="${scrollToTurn}"]`)?.scrollIntoView({ block: "start" });
  }, [scrollToTurn]);

  const kpis = wireKpis(wire, (id) => usageCache.get(id)?.totalTokens, greetingTurn);
  const lastTurn = groups.at(-1)?.turn ?? 0;
  const title = (turn: number) => (!turn ? "Setup" : turn === greetingTurn ? "Conversation started" : `Turn ${shownTurn(turn, greetingTurn)}`);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {wire.length === 0 ? (
        <p className="px-6 py-4 text-sm text-ink-2">Every call to Salesforce and Agent Memory appears here.</p>
      ) : (
        <div className="px-5 pb-3 pt-1">
          <Kpis k={kpis} />
        </div>
      )}
      <div ref={list} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5">
        {groups.map((g) => {
          const stream = streams.find((w) => w.turn === g.turn);
          const steps = stream ? turnSteps(stream) : null;
          return (
            <section key={g.turn} data-turn={g.turn} aria-label={title(g.turn)} className="space-y-2">
              <header className="px-1">
                <h3 className="text-sm font-semibold">{title(g.turn)}</h3>
                {said[g.turn] && g.turn !== greetingTurn && <p className="mt-0.5 line-clamp-2 text-sm text-ink-2">“{said[g.turn]}”</p>}
              </header>
              <ul className="space-y-2">
                {g.entries.map((w) => (
                  <Row key={w.id} entry={w} steps={w.url.includes("/messages/stream") ? steps : null} />
                ))}
              </ul>
              {stream && stream.durationMs !== undefined && <TurnCards entry={stream} conversationId={conversationId} onWire={onWire} />}
              {extracting && g.turn === lastTurn && steps?.wrote && (
                <p className="flex items-center gap-2 rounded-xl bg-tint px-3 py-2 text-sm text-ink-2">
                  <Clock size={14} className="shrink-0" /> Memory extraction runs in the background, about a minute.
                </p>
              )}
            </section>
          );
        })}
        <div ref={end} />
      </div>
    </div>
  );
}

function Kpis({ k }: { k: WireKpis }) {
  const partial = k.tokensPending;
  const items: [string, string, React.ReactNode][] = [
    ["Turns", String(k.turns), <MessagesSquare size={13} />],
    ["Calls", String(k.calls), <Activity size={13} />],
    [partial ? "Tokens so far" : "Tokens", k.tokenTurns ? fmt(k.tokens) : "…", <Coins size={13} />],
    ["Context reads", String(k.contextReads), <BookOpen size={13} />],
    ["Memory writes", String(k.memoryWrites), <PenLine size={13} />],
    ["Avg reply", k.avgReplyMs === null ? "—" : secs(k.avgReplyMs), <Timer size={13} />],
  ];
  return (
    <dl className="grid grid-cols-3 gap-2" aria-label="Summary">
      {items.map(([label, value, icon]) => (
        <div key={label} className="relative flex flex-col-reverse rounded-xl bg-tint px-3 py-2">
          <span aria-hidden className="absolute right-2.5 top-2.5 text-ink-3">{icon}</span>
          <dt className="text-xs text-ink-2">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums leading-tight">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Row({ entry: w, steps }: { entry: WireEntry; steps: ReturnType<typeof turnSteps> | null }) {
  const [open, setOpen] = useState(false);
  const info = describeWire(w);
  const read = READS.has(info.kind);
  const wrote = Boolean(steps?.wrote);
  const status = w.error ? "Error" : w.status ?? "…";
  return (
    <li className={`overflow-hidden rounded-xl bg-surface text-sm shadow-card ${isError(w) ? "ring-1 ring-err/40" : ""}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-start gap-2.5 px-3 py-2.5 text-left">
        <span
          aria-hidden
          className={`grid size-8 place-items-center rounded-[10px] ${wrote ? "bg-sent-chip text-sent-ink" : read ? "bg-recv text-recv-ink" : "bg-tint text-ink-3"}`}
        >
          {wrote ? <PenLine size={15} /> : ICONS[info.kind]}
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold text-ink">{info.title}</span>
            {read && <span className="rounded-full bg-recv px-2 py-0.5 text-xs font-semibold text-recv-ink">Reads memory</span>}
          </span>
          {info.hint && <span className="mt-0.5 block text-xs text-ink-3">{info.hint}</span>}
          <time dateTime={w.startedAt} className="mt-0.5 block font-mono text-xs text-ink-3">{time(w.startedAt)}</time>
        </span>
        <span className="text-right font-mono text-xs leading-[1.6]">
          <span className={`block font-semibold ${isError(w) ? "text-err" : w.status ? "text-ok" : "text-ink-3"}`}>{status}</span>
          <span className="block whitespace-nowrap text-ink-3">{w.durationMs !== undefined ? secs(w.durationMs) : "…"}</span>
        </span>
      </button>
      {steps && steps.steps.length > 0 && (
        <ol className="mx-3 mb-2.5 space-y-1 rounded-lg bg-tint px-3 py-2" aria-label="What the agent did">
          {steps.steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 text-xs">
              <span className="truncate text-ink" title={s.label}>{s.label}</span>
              {s.kind === "write" && <span className="rounded-full bg-sent-chip px-2 py-0.5 font-semibold text-sent-ink">Writes to memory</span>}
              {s.kind === "read" && <span className="rounded-full bg-recv px-2 py-0.5 font-semibold text-recv-ink">Reads memory</span>}
              {(s.kind === "other" || s.kind === "action") && <span />}
              <span className="w-12 text-right font-mono text-ink-3">{secs(s.durationMs)}</span>
            </li>
          ))}
        </ol>
      )}
      {open && <WireDetail entry={w} />}
    </li>
  );
}

// Timing, usage and trust for one turn, as three cards.
function TurnCards({ entry, conversationId, onWire }: { entry: WireEntry; conversationId: string | null; onWire: (entries: WireEntry[]) => void }) {
  const s = turnStats(entry);
  const card = "rounded-xl bg-surface px-3.5 py-3 shadow-card";
  const heading = "text-sm font-semibold";
  const total = Math.max(s.totalMs ?? 0, 1);
  const sfShare = s.sfProcessingMs !== null ? Math.min(100, Math.round((s.sfProcessingMs / total) * 100)) : null;
  return (
    <div className="space-y-2">
      <div className={card}>
        <div className="flex items-baseline justify-between">
          <h4 className={heading}>Timing</h4>
          <span className="font-mono text-sm font-semibold">{secs(s.totalMs)}</span>
        </div>
        {sfShare !== null && (
          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-recv" role="img" aria-label={`Salesforce ${sfShare}% of the turn, network the rest`}>
            <span className="bg-sent-chip" style={{ width: `${sfShare}%` }} />
          </div>
        )}
        <dl className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
          <Stat label="Salesforce" value={secs(s.sfProcessingMs)} />
          <Stat label="Network" value={secs(s.networkMs)} />
          <Stat label="First text" value={secs(s.firstTextMs)} />
        </dl>
      </div>
      {s.traceId && conversationId && <UsageCard conversationId={conversationId} traceId={s.traceId} turn={s.turn} onWire={onWire} />}
      <div className={card}>
        <h4 className={heading}>Trust and trace</h4>
        <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
          <Stat label="Content safe" value={s.contentSafe === null ? "—" : s.contentSafe ? "Yes" : "Flagged"} tone={s.contentSafe === false ? "err" : s.contentSafe ? "ok" : undefined} />
          <Stat label="Cited sources" value={String(s.citedSources)} />
        </dl>
        <div className="mt-2.5 space-y-1.5 text-xs">
          <IdRow label="traceId" value={s.traceId} />
          <IdRow label="planId" value={s.planId} />
          <IdRow label="x-request-id" value={s.requestId} />
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "err" }) {
  return (
    <div>
      <dt className="text-ink-3">{label}</dt>
      <dd className={`font-mono text-sm font-semibold ${tone === "err" ? "text-err" : tone === "ok" ? "text-ok" : "text-ink"}`}>{value}</dd>
    </div>
  );
}

// Usage lands minutes after the turn, so keep asking until it does, even through a failed lookup.
const LIVE_USAGE: UsagePoll = { everyMs: 10_000, forMs: Infinity, retry: true };

function UsageCard({ conversationId, traceId, turn, onWire }: { conversationId: string; traceId: string; turn: number | null; onWire: (entries: WireEntry[]) => void }) {
  const { usage, loading, error, polling, load } = useTurnUsage(conversationId, traceId, turn, onWire, LIVE_USAGE);
  const have = usage && usage.rows > 0 ? usage : null;
  const inShare = have && have.totalTokens ? Math.round((have.inputTokens / have.totalTokens) * 100) : 0;
  return (
    <div className="rounded-xl bg-surface px-3.5 py-3 shadow-card">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold">Usage</h4>
        <span className="text-xs text-ink-3">from Data 360</span>
      </div>
      {error && !polling ? (
        <p className="mt-2 text-xs text-err">{error}</p>
      ) : !usage && !error ? (
        <p className="mt-2 text-xs text-ink-3">{loading ? "Looking up…" : "—"}</p>
      ) : !have ? (
        <div className="mt-2 text-xs text-ink-2">
          {error && <p className="text-err">{error}</p>}
          <p>{error ? "Trying again" : "Not in Data 360 yet. Usage lands a few minutes after the turn. Checking"} every {LIVE_USAGE.everyMs! / 1000} seconds.</p>
          <button onClick={load} disabled={loading} className="mt-1.5 rounded-md bg-tint px-2 py-1 font-medium text-ink-2 hover:text-ink disabled:opacity-50">
            Check now
          </button>
        </div>
      ) : (
        <>
          <p className="mt-1.5">
            <span className="font-mono text-xl font-semibold">{fmt(have.totalTokens)}</span> <span className="text-sm text-ink-3">tokens, {have.llmCalls} LLM {have.llmCalls === 1 ? "call" : "calls"}</span>
          </p>
          <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-recv" role="img" aria-label={`${inShare}% input tokens`}>
            <span className="bg-sent-chip" style={{ width: `${inShare}%` }} />
          </div>
          <p className="mt-1 flex justify-between font-mono text-xs text-ink-2">
            <span>{fmt(have.inputTokens)} in</span>
            <span>{fmt(have.outputTokens)} out</span>
          </p>
          <ul className="mt-2.5 space-y-1">
            {have.models.map((m) => (
              <li key={m.model} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                <ProviderIcon model={m.model} />
                <span className="truncate font-mono" title={m.model}>{m.model}</span>
                <span className="font-mono text-ink-2">{fmt(m.totalTokens)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
