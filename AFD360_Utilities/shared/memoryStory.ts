import { proposalInputs } from "./confirm.ts";
import { describeWire, greetingTurn, packOf, stepKind, stepTitle, stripLead } from "./memoryDemo.ts";
import { streamsByTurn, turnStats } from "./turnStats.ts";
import type { Message, WireEntry } from "./types.ts";

export type StoryKind = "read" | "write" | "action" | "other" | "approval" | "call";

export interface StoryStep {
  id: string;
  kind: StoryKind;
  title: string;
  pack?: string; // mono label on read steps
  inputs?: { label: string; value: string }[]; // approval: the Confirm inputs
  answer?: "approved" | "declined" | "skipped" | "pending";
  durationMs: number | null; // Salesforce clock for stream steps, wire duration for calls
  status?: number; // calls only
  wireId?: string; // calls: opens Sent/Received
  events?: unknown[]; // stream steps: their raw events
  stopped?: boolean; // the stream ended before this step closed, so it has no duration and isn't running
}

export interface TurnStory {
  turn: number;
  said: string;
  greeting: boolean; // the hidden message that opened the conversation, not a customer turn
  steps: StoryStep[];
  wrote: boolean;
  endedAt: string;
}

type Msg = Record<string, any>;
type Ev = { timestamp?: number; originEventId?: string; message?: Msg };
type RawStep = { label: string; confirm?: Msg; startMs: number; durationMs: number | null; from: number; to: number };

const TOOL_BATCH = "propertyType/search__toolBatch";

// turnStats' step walk, also keeping where each step's events start and end, and the Confirm as a step of its own.
function streamSteps(w: WireEntry): { steps: RawStep[]; events: unknown[] } {
  const events = w.streamEvents ?? [];
  const data = events.map((e) => (e.data ?? {}) as Ev);
  const origin = data.map((d) => parseInt(d.originEventId ?? "", 10)).find((n) => Number.isFinite(n)) ?? null;
  const steps: RawStep[] = [];
  let batchOpen = false;
  data.forEach((d, i) => {
    const m = d.message ?? {};
    if (origin === null || typeof d.timestamp !== "number") return;
    const t = d.timestamp - origin;
    const isBatch = m.type === "LightningChunk" && m.lightningType === TOOL_BATCH;
    if (isBatch && batchOpen) return;
    const open = steps.at(-1);
    if (open && open.durationMs === null) open.durationMs = t - open.startMs;
    batchOpen = isBatch;
    const label = m.type === "ProgressIndicator" ? String(m.message || m.indicatorType || "Working") : isBatch ? "Tool calls (streamed)" : null;
    if (label === null && m.type !== "Confirm") return;
    if (open) open.to = i;
    steps.push({ label: label ?? "", confirm: m.type === "Confirm" ? m : undefined, startMs: t, durationMs: null, from: i, to: events.length });
  });
  return { steps, events };
}

const ANSWERS = { approved: "approved", "partially-approved": "approved", rejected: "declined", superseded: "skipped" } as const;

function approvalStep(id: string, confirm: Msg, agentMessage: Message | undefined): Omit<StoryStep, "durationMs" | "events"> {
  const items = (confirm.confirm as { value: unknown }[] | undefined) ?? [];
  const status = agentMessage?.confirm?.status;
  return {
    id,
    kind: "approval",
    title: "Asked before changing anything",
    inputs: items.flatMap((item) => proposalInputs(item.value).map(({ label, value }) => ({ label, value }))),
    answer: (status && ANSWERS[status as keyof typeof ANSWERS]) || "pending",
  };
}

const isStream = (w: WireEntry) => w.url.includes("/messages/stream") && w.turn !== null;

const textOf = (m: Message | undefined) =>
  stripLead((m?.parts ?? []).flatMap((p) => (p.kind === "text" ? [p.markdown] : [])).join("\n").trim());

// One story per turn, from its last stream (even one that failed before any event) and the messages of that turn.
export function turnStories(messages: Message[], wire: WireEntry[]): TurnStory[] {
  const byTurn = new Map<number, WireEntry>();
  for (const w of wire.filter(isStream).sort((a, b) => a.startedAt.localeCompare(b.startedAt))) byTurn.set(w.turn!, w);
  const greeting = greetingTurn(messages);
  return [...byTurn.entries()].sort((a, b) => a[0] - b[0]).map(([turn, w]) => {
    const { steps: raw, events } = streamSteps(w);
    const agentMessage = messages.find((m) => m.turn === turn && m.role === "agent" && m.confirm);
    const steps: StoryStep[] = [
      { id: w.id, kind: "call", title: describeWire(w).title, durationMs: w.durationMs ?? null, status: w.status, wireId: w.id },
      ...raw.map((s, n): StoryStep => {
        const id = `${w.id}:${n}`;
        const stopped = s.durationMs === null && w.durationMs !== undefined;
        const slice = { durationMs: s.durationMs, events: events.slice(s.from, s.to), ...(stopped ? { stopped } : {}) };
        if (s.confirm) return { ...approvalStep(id, s.confirm, agentMessage), ...slice };
        const pack = packOf(s.label);
        return { id, kind: stepKind(s.label), title: stepTitle(s.label), ...(pack ? { pack } : {}), ...slice };
      }),
    ];
    return {
      turn,
      said: textOf(messages.filter((m) => m.turn === turn && m.role === "user").at(-1)),
      greeting: turn === greeting,
      steps,
      wrote: steps.some((s) => s.kind === "write"),
      endedAt: new Date(Date.parse(w.startedAt) + (w.durationMs ?? 0)).toISOString(),
    };
  });
}

export interface Summary {
  turns: number;
  calls: number;
  tokens: number;
  tokensPending: boolean;
}

// The one-line summary over Behind the scenes; tokensOf gives a trace's total once Data 360 has it.
// The greeting turn's calls and tokens count; it isn't a turn, as in the All calls tiles.
export function storySummary(wire: WireEntry[], tokensOf: (traceId: string) => number | undefined, greeting: number | null = null): Summary {
  const streams = streamsByTurn(wire);
  const known = streams.map((w) => tokensOf(turnStats(w).traceId ?? "")).filter((n): n is number => n !== undefined);
  const turns = streams.filter((w) => w.turn !== greeting).length;
  return { turns, calls: wire.length, tokens: known.reduce((a, b) => a + b, 0), tokensPending: known.length < streams.length };
}

// The finished turns whose Data 360 usage the summary needs, one per trace.
export function usageTargets(wire: WireEntry[]): { traceId: string; turn: number }[] {
  const seen = new Set<string>();
  return streamsByTurn(wire).flatMap((w) => {
    const traceId = turnStats(w).traceId;
    if (w.durationMs === undefined || !traceId || seen.has(traceId)) return [];
    seen.add(traceId);
    return [{ traceId, turn: w.turn! }];
  });
}

export const STALL_MS = 300_000;

export type Extraction = { turn: number; state: "running" | "done" | "stalled"; memoryId?: string; elapsedMs: number };

// Each turn that saved a note, across every conversation, takes the first new memory that arrived after it ended,
// oldest turn first; the result is split back per conversation.
export function sessionExtractions(sessions: TurnStory[][], arrivals: { memoryId: string; at: number }[], now: number): Extraction[][] {
  const queue = [...arrivals].sort((a, b) => a.at - b.at);
  const writes = sessions
    .flatMap((stories, session) => stories.filter((s) => s.wrote).map((s) => ({ session, s, ended: Date.parse(s.endedAt) })))
    .sort((a, b) => a.ended - b.ended);
  const out: Extraction[][] = sessions.map(() => []);
  for (const { session, s, ended } of writes) {
    const i = queue.findIndex((a) => a.at >= ended);
    if (i >= 0) {
      const [hit] = queue.splice(i, 1);
      out[session].push({ turn: s.turn, state: "done", memoryId: hit.memoryId, elapsedMs: hit.at - ended });
    } else {
      const elapsedMs = now - ended;
      out[session].push({ turn: s.turn, state: elapsedMs >= STALL_MS ? "stalled" : "running", elapsedMs });
    }
  }
  return out.map((xs) => xs.sort((a, b) => a.turn - b.turn));
}

// The memory watch runs until no note anywhere in the session is still being turned into a memory.
export const stillExtracting = (sessions: TurnStory[][], arrivals: { memoryId: string; at: number }[], now: number) =>
  sessionExtractions(sessions, arrivals, now).some((xs) => xs.some((x) => x.state === "running"));
