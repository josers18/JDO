import { groupWire, shownTurn, stripLead } from "./memoryDemo.ts";
import type { Extraction, TurnStory } from "./memoryStory.ts";
import type { Conversation, WireEntry } from "./types.ts";

// One conversation with the selected customer; the tab keeps them all until the page reloads or the customer changes.
export interface MemorySession {
  conv: Conversation;
  wire: WireEntry[];
  startedAt: string;
}

export type Lane = "customer" | "agent" | "salesforce" | "memory" | "wire";

export interface TimelineCell {
  lane: Lane;
  title: string;
  detail?: string;
  pending?: boolean;
}

export interface TimelineColumn {
  session: number;
  turn: number;
  shown: number; // the turn number to display: the greeting isn't counted
  at: string;
  newConversation: boolean;
  cells: TimelineCell[];
  calls: number;
}

const ANSWER = { approved: "Approved", declined: "Declined", skipped: "Not answered (replied with a message)", pending: "Waiting for an answer" } as const;

function agentCell(story: TurnStory): TimelineCell {
  const approval = story.steps.find((s) => s.kind === "approval");
  if (approval) return { lane: "agent", title: approval.title, detail: ANSWER[approval.answer ?? "pending"] };
  return { lane: "agent", title: "Replied" };
}

function memoryCell(ex: Extraction | undefined, endedAt: string, arrivalsAt: Record<string, number>): TimelineCell {
  if (ex?.state === "done") {
    const at = ex.memoryId !== undefined ? arrivalsAt[ex.memoryId] : undefined;
    const ms = at !== undefined ? at - Date.parse(endedAt) : ex.elapsedMs;
    return { lane: "memory", title: "Saved a note", detail: `Became a memory ${Math.round(ms / 1000)} s later` };
  }
  if (ex?.state === "stalled") return { lane: "memory", title: "Saved a note", detail: "Still no memory" };
  return { lane: "memory", title: "Saved a note", detail: "Turning it into a memory", pending: true };
}

// One column per customer turn across this session's conversations; calls made before a conversation's first
// customer message (setup and the greeting) count in its first column.
export function timelineColumns(
  sessions: { stories: TurnStory[]; wire: WireEntry[]; startedAt: string }[],
  extractions: Extraction[][],
  arrivalsAt: Record<string, number>,
): TimelineColumn[] {
  return sessions.flatMap((s, session) => {
    const groups = groupWire(s.wire);
    const greeting = s.stories.find((st) => st.greeting)?.turn ?? null;
    const callsOf = (turn: number) => groups.find((g) => g.turn === turn)?.entries.length ?? 0;
    const before = callsOf(0) + (greeting !== null ? callsOf(greeting) : 0);
    return s.stories.filter((st) => !st.greeting).map((story, n): TimelineColumn => {
      // A read with no pack is the agent recalling Agent Memory; pack reads and actions are Salesforce.
      const changes = story.steps.filter((st) => (st.kind === "read" && st.pack) || st.kind === "action");
      const recalled = story.steps.some((st) => st.kind === "read" && !st.pack);
      const packs = changes.flatMap((st) => (st.pack ? [st.pack] : []));
      const calls = callsOf(story.turn) + (n === 0 ? before : 0);
      const cells: TimelineCell[] = [{ lane: "customer", title: story.said }, agentCell(story)];
      if (changes.length) cells.push({ lane: "salesforce", title: changes.map((st) => st.title).join(", "), ...(packs.length ? { detail: packs.join(", ") } : {}) });
      if (recalled) cells.push({ lane: "memory", title: "Checked what they said before" });
      if (story.wrote) cells.push(memoryCell(extractions[session]?.find((e) => e.turn === story.turn), story.endedAt, arrivalsAt));
      cells.push({ lane: "wire", title: `${calls} call${calls === 1 ? "" : "s"}` });
      return { session, turn: story.turn, shown: shownTurn(story.turn, greeting), at: story.endedAt, newConversation: session > 0 && n === 0, cells, calls };
    });
  });
}

const norm = (line: string) => stripLead(line.trim()).replace(/\s+/g, " ").toLowerCase();
export const sameLine = (a: string, b: string) => norm(a) === norm(b);

// Earlier ticks once the earlier line is sent; today only when its line is sent in a later conversation than that.
// A scenario built on an existing memory has no earlier line: the memory is already there, so today can go any time.
export function guideProgress(s: { earlier: string | null; today: string }, sessions: { said: string[] }[]): { earlier: boolean; today: boolean } {
  const says = (x: { said: string[] }, line: string) => x.said.some((l) => sameLine(l, line));
  if (s.earlier === null) return { earlier: true, today: sessions.some((x) => says(x, s.today)) };
  const earlier = s.earlier;
  const first = sessions.findIndex((x) => says(x, earlier));
  if (first < 0) return { earlier: false, today: false };
  return { earlier: true, today: sessions.slice(first + 1).some((x) => says(x, s.today)) };
}
