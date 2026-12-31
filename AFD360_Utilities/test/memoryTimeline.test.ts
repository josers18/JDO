import { describe, expect, it } from "vitest";
import type { Extraction, StoryStep, TurnStory } from "../shared/memoryStory.ts";
import { guideProgress, sameLine, timelineColumns } from "../shared/memoryTimeline.ts";
import type { WireEntry } from "../shared/types.ts";

const STREAM = "https://api.salesforce.com/einstein/ai-agent/v1/sessions/s/messages/stream";
const call = (id: string, turn: number, at: string, label = "Send message (stream)", url = STREAM): WireEntry => ({
  id, turn, label, startedAt: at, method: "POST", url, requestHeaders: {}, status: 200,
});
const step = (kind: StoryStep["kind"], title: string, pack?: string): StoryStep => ({ id: title, kind, title, pack, durationMs: 100 });
const story = (turn: number, said: string, steps: StoryStep[], endedAt: string, greeting = false): TurnStory => ({
  turn, said, greeting, steps: [step("call", "Send message"), ...steps], wrote: steps.some((s) => s.kind === "write"), endedAt,
});

const first = {
  startedAt: "2026-12-31T10:00:00.000Z",
  stories: [story(1, "I'm heading to Lisbon", [step("read", "Read what they said before"), step("read", "Checked your cases", "Service_Case_Context"), step("write", "Saved a note to Agent Memory")], "2026-12-31T10:00:05.000Z")],
  wire: [call("s", 0, "2026-12-31T10:00:00.000Z", "Start session", "https://x/sessions"), call("w1", 1, "2026-12-31T10:00:01.000Z")],
};
const second = {
  startedAt: "2026-12-31T10:05:00.000Z",
  stories: [story(1, "Hello", [], "2026-12-31T10:05:03.000Z")],
  wire: [call("w2", 1, "2026-12-31T10:05:01.000Z")],
};

describe("timelineColumns", () => {
  const done: Extraction = { turn: 1, state: "done", memoryId: "m1", elapsedMs: 69_400 };
  const columns = timelineColumns([first, second], [[done], []], { m1: Date.parse("2026-12-31T10:01:14.400Z") });

  it("gives one column per turn and marks where a new conversation started", () => {
    expect(columns.map((c) => [c.session, c.turn, c.newConversation])).toEqual([[0, 1, false], [1, 1, true]]);
    expect(columns[0].cells.find((c) => c.lane === "customer")?.title).toBe("I'm heading to Lisbon");
  });

  it("adds a Salesforce cell only for turns that read or changed something", () => {
    expect(columns[0].cells.some((c) => c.lane === "salesforce")).toBe(true);
    expect(columns[1].cells.some((c) => c.lane === "salesforce")).toBe(false);
  });

  it("says how long the note took to become a memory", () => {
    const cell = columns[0].cells.find((c) => c.lane === "memory" && c.title === "Saved a note")!;
    expect(cell.title).toBe("Saved a note");
    expect(cell.detail).toBe("Became a memory 69 s later");
    expect(cell.pending).toBeFalsy();
  });

  it("shows a running extraction as pending", () => {
    const [col] = timelineColumns([first], [[{ turn: 1, state: "running", elapsedMs: 20_000 }]], {});
    expect(col.cells.find((c) => c.lane === "memory" && c.title === "Saved a note")?.pending).toBe(true);
  });

  it("puts a recall without a pack in the Agent Memory lane, not Salesforce", () => {
    const recall = { ...second, stories: [story(1, "Hello", [step("read", "Read what they said before")], "2026-12-31T10:05:03.000Z")] };
    const [col] = timelineColumns([recall], [[]], {});
    expect(col.cells.some((c) => c.lane === "salesforce")).toBe(false);
    expect(col.cells.filter((c) => c.lane === "memory").map((c) => c.title)).toEqual(["Checked what they said before"]);
  });

  it("shows the recall and the saved note together when a turn does both", () => {
    expect(columns[0].cells.filter((c) => c.lane === "memory").map((c) => c.title)).toEqual(["Checked what they said before", "Saved a note"]);
  });

  it("says an approval answered by typing was not answered", () => {
    const typed = { ...second, stories: [story(1, "Actually, never mind", [{ ...step("approval", "Asked before changing anything"), answer: "skipped" }], "2026-12-31T10:05:03.000Z")] };
    const [col] = timelineColumns([typed], [[]], {});
    expect(col.cells.find((c) => c.lane === "agent")?.detail).toBe("Not answered (replied with a message)");
  });

  it("counts the turn's calls, with the session start in the first column", () => {
    expect(columns.map((c) => c.calls)).toEqual([2, 1]);
    expect(columns[0].cells.find((c) => c.lane === "wire")?.title).toBe("2 calls");
  });
});

describe("guideProgress", () => {
  const trip = { earlier: "I'm heading to Lisbon January 10 to 24 with my family.", today: "My card got declined at dinner last night. What's going on?" };
  const remembered = { earlier: null, today: "Any news on the address change for my move?" };

  it("matches lines whatever their case and spacing", () => {
    expect(sameLine("  i'm heading to Lisbon January 10 to 24   with my family. ", trip.earlier)).toBe(true);
    expect(sameLine("I'm heading to Lisbon", trip.earlier)).toBe(false);
  });

  it("ticks earlier when any conversation said the earlier line", () => {
    const p = guideProgress(trip, [{ said: ["Hi"] }, { said: ["  i'm heading to Lisbon January 10 to 24 with my family. "] }]);
    expect(p).toEqual({ earlier: true, today: false });
  });

  it("ticks today only in a later conversation than the earlier line", () => {
    expect(guideProgress(trip, [{ said: [trip.earlier, trip.today] }])).toEqual({ earlier: true, today: false });
    expect(guideProgress(trip, [{ said: [trip.earlier] }, { said: [trip.today] }])).toEqual({ earlier: true, today: true });
    expect(guideProgress(trip, [{ said: [trip.today] }, { said: [trip.earlier] }])).toEqual({ earlier: true, today: false });
  });

  it("treats a scenario built on an existing memory as already remembered", () => {
    expect(guideProgress(remembered, [])).toEqual({ earlier: true, today: false });
    expect(guideProgress(remembered, [{ said: ["Hi", " any news on the address change for my move? "] }])).toEqual({ earlier: true, today: true });
  });
});

describe("timelineColumns with a greeting", () => {
  const greeted = {
    startedAt: "2026-12-31T10:00:00.000Z",
    stories: [story(1, "[conversation started]", [], "2026-12-31T10:00:02.000Z", true), story(2, "Hi", [], "2026-12-31T10:00:09.000Z")],
    wire: [call("s", 0, "2026-12-31T10:00:00.000Z", "Start session", "https://x/sessions"), call("g", 1, "2026-12-31T10:00:01.000Z"), call("h", 2, "2026-12-31T10:00:05.000Z")],
  };

  it("leaves the greeting out and numbers the customer's first turn 1", () => {
    const cols = timelineColumns([greeted], [[]], {});
    expect(cols.map((c) => ({ turn: c.turn, shown: c.shown, newConversation: c.newConversation }))).toEqual([{ turn: 2, shown: 1, newConversation: false }]);
    expect(cols[0].calls).toBe(3);
  });

  it("marks a new conversation on its first turn after the greeting", () => {
    const cols = timelineColumns([greeted, greeted], [[], []], {});
    expect(cols.map((c) => [c.session, c.newConversation])).toEqual([[0, false], [1, true]]);
  });
});
