import { proposalInputs } from "./confirm.ts";
import { describeWire, packOf, stepKind, stepTitle, stripLead } from "./memoryDemo.ts";
import { streamsByTurn, turnStats } from "./turnStats.ts";
import type { Message, WireEntry } from "./types.ts";

export type StoryKind = "read" | "write" | "action" | "other" | "approval" | "call";

export interface StoryStep {
  id: string;
  kind: StoryKind;
  title: string;
  pack?: string; // mono label on read steps
  inputs?: { label: string; value: string }[]; // approval: the Confirm inputs
  answer?: "approved" | "declined" | "pending";
  durationMs: number | null; // Salesforce clock for stream steps, wire duration for calls
  status?: number; // calls only
  wireId?: string; // calls: opens Sent/Received
  events?: unknown[]; // stream steps: their raw events
}

export interface TurnStory {
  turn: number;
  said: string;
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

const ANSWERS = { approved: "approved", "partially-approved": "approved", rejected: "declined" } as const;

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
  return [...byTurn.entries()].sort((a, b) => a[0] - b[0]).map(([turn, w]) => {
    const { steps: raw, events } = streamSteps(w);
    const agentMessage = messages.find((m) => m.turn === turn && m.role === "agent" && m.confirm);
    const steps: StoryStep[] = [
      { id: w.id, kind: "call", title: describeWire(w).title, durationMs: w.durationMs ?? null, status: w.status, wireId: w.id },
      ...raw.map((s, n): StoryStep => {
        const id = `${w.id}:${n}`;
        const slice = { durationMs: s.durationMs, events: events.slice(s.from, s.to) };
        if (s.confirm) return { ...approvalStep(id, s.confirm, agentMessage), ...slice };
        const pack = packOf(s.label);
        return { id, kind: stepKind(s.label), title: stepTitle(s.label), ...(pack ? { pack } : {}), ...slice };
      }),
    ];
    return {
      turn,
      said: textOf(messages.find((m) => m.turn === turn && m.role === "user")),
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
export function storySummary(wire: WireEntry[], tokensOf: (traceId: string) => number | undefined): Summary {
  const streams = streamsByTurn(wire);
  const known = streams.map((w) => tokensOf(turnStats(w).traceId ?? "")).filter((n): n is number => n !== undefined);
  return { turns: streams.length, calls: wire.length, tokens: known.reduce((a, b) => a + b, 0), tokensPending: known.length < streams.length };
}

export const STALL_MS = 300_000;

export type Extraction = { turn: number; state: "running" | "done" | "stalled"; memoryId?: string; elapsedMs: number };

// Each turn that saved a note takes the first new memory that arrived after it ended, oldest turn first.
export function extractions(stories: TurnStory[], arrivals: { memoryId: string; at: number }[], now: number): Extraction[] {
  const queue = [...arrivals].sort((a, b) => a.at - b.at);
  return stories.filter((s) => s.wrote).map((s) => {
    const ended = Date.parse(s.endedAt);
    const i = queue.findIndex((a) => a.at >= ended);
    if (i >= 0) {
      const [hit] = queue.splice(i, 1);
      return { turn: s.turn, state: "done", memoryId: hit.memoryId, elapsedMs: hit.at - ended };
    }
    const elapsedMs = now - ended;
    return { turn: s.turn, state: elapsedMs >= STALL_MS ? "stalled" : "running", elapsedMs };
  });
}
