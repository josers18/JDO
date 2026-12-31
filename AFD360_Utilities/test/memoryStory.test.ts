import { describe, expect, it } from "vitest";
import { STALL_MS, sessionExtractions, stillExtracting, storySummary, turnStories, usageTargets, type TurnStory } from "../shared/memoryStory.ts";
import type { ConfirmStatus, Message, WireEntry } from "../shared/types.ts";

const ORIGIN = 1_800_000_000_000;
const STREAM = "https://api.salesforce.com/einstein/ai-agent/v1/sessions/s/messages/stream";

// One stream event at t ms on Salesforce's clock, shaped like the Agent API's.
const ev = (t: number, event: string, message: Record<string, unknown>) => ({
  t: t + 200,
  event,
  data: { timestamp: ORIGIN + t, originEventId: String(ORIGIN), traceId: "trace-1", message },
});
const progress = (t: number, text: string) => ev(t, "PROGRESS_INDICATOR", { type: "ProgressIndicator", message: text });
const inform = (t: number) => ev(t, "INFORM", { type: "Inform", message: "Here you go." });
const end = (t: number) => ev(t, "END_OF_TURN", { type: "EndOfTurn" });

const stream = (id: string, turn: number, events: WireEntry["streamEvents"], at = "2026-12-31T10:00:00.000Z"): WireEntry => ({
  id, turn, label: "Send message (stream)", startedAt: at, method: "POST", url: STREAM, requestHeaders: {}, status: 200,
  streamEvents: events, durationMs: 4_000,
});
const user = (turn: number, text: string): Message => ({ id: `u${turn}`, role: "user", turn, createdAt: "", parts: [{ kind: "text", markdown: text }] });
const agent = (turn: number, status?: ConfirmStatus): Message => ({
  id: `a${turn}`, role: "agent", turn, createdAt: "", parts: [], ...(status ? { confirm: { status } } : {}),
});

describe("turnStories", () => {
  it("heads the turn with its call, then the read, pack and write steps", () => {
    const w = stream("w1", 1, [
      progress(100, "Loading customer context..."), progress(900, "Checking your cases..."),
      progress(1_700, "Recording the note..."), inform(2_500), end(2_600),
    ]);
    const [story] = turnStories([user(1, "Individual ID 001am00000qvjsGAAQ. My paycheck didn't show up")], [w]);
    expect(story.said).toBe("My paycheck didn't show up");
    expect(story.wrote).toBe(true);
    expect(story.steps.map((s) => s.kind)).toEqual(["call", "read", "read", "write"]);
    expect(story.steps[0]).toMatchObject({ title: "Send message", status: 200, durationMs: 4_000, wireId: "w1" });
    expect(story.steps[1].pack).toBeUndefined();
    expect(story.steps[2]).toMatchObject({ pack: "Service_Case_Context", title: "Checked your cases", durationMs: 800 });
    expect(story.steps[2].events).toHaveLength(1);
    expect(story.endedAt).toBe("2026-12-31T10:00:04.000Z");
  });

  const confirmTurn = (status?: ConfirmStatus) =>
    turnStories([user(1, "Yes please"), agent(1, status)], [stream("w1", 1, [
      progress(100, "Loading customer context..."),
      ev(800, "CONFIRM", {
        type: "Confirm", id: "m1", message: "Shall I add that?",
        confirm: [{ type: "copilotActionInput/update_case_179iw0000006YDV", value: { caseNumber: "00001690", newDetails: "Expected pay date 15th" } }],
      }),
      end(900),
    ])])[0];

  it("shows the Confirm as an approval step with its inputs", () => {
    const step = confirmTurn("approved").steps.find((s) => s.kind === "approval")!;
    expect(step.title).toBe("Asked before changing anything");
    expect(step.inputs).toContainEqual({ label: "Case number", value: "00001690" });
    expect(step.answer).toBe("approved");
  });

  it("follows the customer's answer to the approval", () => {
    const answer = (s?: ConfirmStatus) => confirmTurn(s).steps.find((x) => x.kind === "approval")!.answer;
    expect(answer("rejected")).toBe("declined");
    expect(answer("pending")).toBe("pending");
    expect(answer(undefined)).toBe("pending");
  });

  it("marks an approval answered by typing as not answered, not waiting", () => {
    expect(confirmTurn("superseded").steps.find((x) => x.kind === "approval")!.answer).toBe("skipped");
  });

  it("stops the last step of a stream that ended without closing it", () => {
    const failed = { ...stream("w1", 1, [progress(100, "Loading customer context..."), progress(900, "Checking your cases...")]), status: 500 };
    const [story] = turnStories([user(1, "Hi")], [failed]);
    expect(story.steps.at(-1)).toMatchObject({ durationMs: null, stopped: true });
    expect(story.steps[1].stopped).toBeUndefined();
  });

  it("keeps the open step of a stream still in flight running", () => {
    const live = { ...stream("w1", 1, [progress(100, "Loading customer context...")]), durationMs: undefined };
    const [story] = turnStories([user(1, "Hi")], [live]);
    expect(story.steps.at(-1)).toMatchObject({ durationMs: null });
    expect(story.steps.at(-1)!.stopped).toBeUndefined();
  });

  it("gives a turn without progress events only its call", () => {
    const [story] = turnStories([user(1, "Hi")], [stream("w1", 1, [inform(300), end(400)])]);
    expect(story.steps.map((s) => s.kind)).toEqual(["call"]);
    expect(story.wrote).toBe(false);
  });

  it("keeps a turn whose stream failed before any event", () => {
    const failed = { ...stream("w1", 1, []), status: 500, durationMs: 1_200 };
    const [story] = turnStories([user(1, "Hi")], [failed]);
    expect(story.steps).toHaveLength(1);
    expect(story.steps[0]).toMatchObject({ kind: "call", status: 500, durationMs: 1_200 });
  });
});

describe("turnStories after a failed greeting", () => {
  it("tells the customer's first message, not the greeting, when both landed in turn 1", () => {
    const failed: Message = { id: "e1", role: "error", turn: 1, createdAt: "", parts: [{ kind: "text", markdown: "Agent API 500" }] };
    const messages = [user(1, "[conversation started]"), failed, { ...user(1, "I lost my card"), id: "u1b" }, agent(1)];
    const [story] = turnStories(messages, [stream("w1", 1, [inform(10)])]);
    expect(story).toMatchObject({ turn: 1, said: "I lost my card", greeting: false });
  });
});

describe("storySummary", () => {
  const usage = { ...stream("u1", 1, undefined), url: "https://x/ssot/query-sql", label: "Turn usage" };
  const second = (trace: string) => stream("w2", 2, [{ ...progress(0, "Loading customer context..."), data: { ...progress(0, "").data, traceId: trace } }], "2026-12-31T10:01:00.000Z");

  it("counts every Wire row as a call and marks partial tokens as pending", () => {
    const wire = [stream("w1", 1, [inform(10)]), second("trace-2"), usage];
    const s = storySummary(wire, (trace) => (trace === "trace-1" ? 1_234 : undefined));
    expect(s).toEqual({ turns: 2, calls: 3, tokens: 1_234, tokensPending: true });
  });

  it("stops saying pending once every turn's usage is in", () => {
    const s = storySummary([stream("w1", 1, [inform(10)]), second("trace-2")], (trace) => (trace === "trace-1" ? 1_000 : 500));
    expect(s).toEqual({ turns: 2, calls: 2, tokens: 1_500, tokensPending: false });
  });

  it("has no turns or tokens before the first message", () => {
    expect(storySummary([usage, usage], () => undefined)).toEqual({ turns: 0, calls: 2, tokens: 0, tokensPending: false });
  });

  it("leaves the greeting out of turns but counts its calls and tokens", () => {
    const wire = [stream("w1", 1, [inform(10)]), second("trace-2")];
    const s = storySummary(wire, (trace) => (trace === "trace-1" ? 1_000 : undefined), 1);
    expect(s).toEqual({ turns: 1, calls: 2, tokens: 1_000, tokensPending: true });
    expect(storySummary(wire.slice(0, 1), () => 1_000, 1)).toEqual({ turns: 0, calls: 1, tokens: 1_000, tokensPending: false });
  });
});

describe("usageTargets", () => {
  it("lists each finished turn's trace once, and skips streams still in flight or without a trace", () => {
    const live = { ...stream("w3", 3, [{ ...inform(10), data: { ...inform(10).data, traceId: "trace-3" } }]), durationMs: undefined };
    const noTrace = stream("w4", 4, [{ ...inform(10), data: { timestamp: ORIGIN, message: {} } }]);
    const retry = stream("w1b", 1, [inform(10)], "2026-12-31T10:00:30.000Z");
    expect(usageTargets([stream("w1", 1, [inform(10)]), retry, live, noTrace])).toEqual([{ traceId: "trace-1", turn: 1 }]);
  });
});

describe("sessionExtractions", () => {
  const extractions = (st: TurnStory[], arrivals: { memoryId: string; at: number }[], now: number) => sessionExtractions([st], arrivals, now)[0];
  const story = (turn: number, wrote: boolean, endedAt: string): TurnStory => ({ turn, said: "", greeting: false, steps: [], wrote, endedAt });
  const t0 = Date.parse("2026-12-31T10:00:00.000Z");
  const stories = [story(1, true, "2026-12-31T10:00:00.000Z"), story(2, false, "2026-12-31T10:01:00.000Z"), story(3, true, "2026-12-31T10:02:00.000Z")];

  it("pairs the first new memory with the first turn that saved a note", () => {
    const got = extractions(stories, [{ memoryId: "m1", at: t0 + 50_000 }], t0 + 180_000);
    expect(got).toEqual([
      { turn: 1, state: "done", memoryId: "m1", elapsedMs: 50_000 },
      { turn: 3, state: "running", elapsedMs: 60_000 },
    ]);
  });

  it("completes the next writing turn with the next memory, in arrival order", () => {
    const got = extractions(stories, [{ memoryId: "m2", at: t0 + 190_000 }, { memoryId: "m1", at: t0 + 50_000 }], t0 + 200_000);
    expect(got.map((e) => [e.turn, e.state, e.memoryId])).toEqual([[1, "done", "m1"], [3, "done", "m2"]]);
  });

  it("never uses one memory for two turns", () => {
    const got = extractions(stories, [{ memoryId: "m1", at: t0 + 150_000 }], t0 + 200_000);
    expect(got.filter((e) => e.memoryId === "m1")).toHaveLength(1);
    expect(got[1].state).toBe("running");
  });

  it("gives one memory to only one conversation, oldest note first", () => {
    const earlier = [story(1, true, "2026-12-31T10:00:00.000Z")];
    const later = [story(1, true, "2026-12-31T10:01:00.000Z")];
    const got = sessionExtractions([earlier, later], [{ memoryId: "m1", at: t0 + 90_000 }], t0 + 100_000);
    expect(got).toEqual([
      [{ turn: 1, state: "done", memoryId: "m1", elapsedMs: 90_000 }],
      [{ turn: 1, state: "running", elapsedMs: 40_000 }],
    ]);
  });

  it("keeps watching until every note in the session became a memory or stalled", () => {
    const one = [{ memoryId: "m1", at: t0 + 50_000 }];
    expect(stillExtracting([stories], one, t0 + 180_000)).toBe(true);
    expect(stillExtracting([stories], [...one, { memoryId: "m2", at: t0 + 190_000 }], t0 + 200_000)).toBe(false);
    expect(stillExtracting([stories], one, t0 + 120_000 + STALL_MS)).toBe(false);
  });

  it("stalls a running turn after STALL_MS", () => {
    const got = extractions([story(1, true, "2026-12-31T10:00:00.000Z")], [], t0 + STALL_MS);
    expect(got).toEqual([{ turn: 1, state: "stalled", elapsedMs: STALL_MS }]);
  });
});

describe("greeting story", () => {
  it("marks the turn that started the conversation", () => {
    const wire = [stream("w1", 1, [inform(100), end(200)]), stream("w2", 2, [inform(100), end(200)], "2026-12-31T10:01:00.000Z")];
    const stories = turnStories([user(1, "[conversation started]"), user(2, "Hi")], wire);
    expect(stories.map((s) => s.greeting)).toEqual([true, false]);
  });
});
