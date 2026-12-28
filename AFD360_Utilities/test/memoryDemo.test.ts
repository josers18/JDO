import { describe, expect, it } from "vitest";
import {
  KNOWN_CUSTOMERS,
  TOPICS,
  agentConversation,
  describeWire,
  firstMessage,
  groupWire,
  initials,
  newMemoryIds,
  stepKind,
  stripLead,
  writeBlock,
} from "../shared/memoryDemo.ts";
import type { WireEntry } from "../shared/types.ts";

const entry = (label: string, startedAt: string, turn: number | null, url = "https://x/y"): WireEntry => ({
  id: `${label}-${startedAt}`, turn, label, startedAt, method: "POST", url, requestHeaders: {},
});

describe("topics", () => {
  it("offers several statements in every category", () => {
    expect(Object.keys(TOPICS).length).toBeGreaterThanOrEqual(8);
    for (const lines of Object.values(TOPICS)) expect(lines.length).toBeGreaterThanOrEqual(3);
  });
});

describe("first message", () => {
  it("names the customer, and the lead strips back off", () => {
    const text = firstMessage("001am00000qvjsGAAQ", "I lost my debit card.");
    expect(text).toBe("Individual ID 001am00000qvjsGAAQ. I lost my debit card.");
    expect(stripLead(text)).toBe("I lost my debit card.");
    expect(stripLead("No lead here.")).toBe("No lead here.");
  });
});

describe("write protection", () => {
  it("blocks the two customers that must not be written to, not the rehearsal one", () => {
    expect(writeBlock("001am00000qvjsCAAQ")).toMatch(/curated/);
    expect(writeBlock("001am00000qvjsAAAQ")).toBeTruthy();
    expect(writeBlock("001am00000qvjsGAAQ")).toBeUndefined();
    expect(KNOWN_CUSTOMERS).toHaveLength(3);
  });
});

describe("initials", () => {
  it("takes the first two words", () => {
    expect(initials("Nigel E Morris")).toBe("NE");
    expect(initials("  ")).toBe("?");
  });
});

describe("step kinds", () => {
  it("tells the context load from the note write", () => {
    expect(stepKind("Get customer context")).toBe("read");
    expect(stepKind("Record customer note")).toBe("write");
    expect(stepKind("Saving a note to memory")).toBe("write");
    expect(stepKind("Understanding your request")).toBe("other");
  });
});

describe("describeWire", () => {
  it("names the calls the demo talks about", () => {
    expect(describeWire(entry("Send message (stream)", "t", 1, "https://x/sessions/s/messages/stream")).title).toBe("Send message");
    expect(describeWire(entry("Start session", "t", 0)).kind).toBe("session");
    expect(describeWire(entry("Agent Memory: Memories: Customer_Memory", "t", null))).toMatchObject({ kind: "memories", hint: "Customer_Memory" });
    expect(describeWire(entry("Agent Memory: Read conversation", "t", null)).kind).toBe("conversation");
    expect(describeWire(entry("Turn usage (Data 360)", "t", 1)).kind).toBe("usage");
    expect(describeWire(entry("Agent Memory: JWT bearer login", "t", null)).kind).toBe("login");
    expect(describeWire(entry("Submit SQL query", "t", null)).title).toBe("Search customers");
  });
});

describe("groupWire", () => {
  it("files memory reads under the latest turn that had started", () => {
    const wire = [
      entry("Agent Memory: Memories: Customer_Memory", "2026-12-28T10:00:00.000Z", null),
      entry("Start session", "2026-12-28T10:00:05.000Z", 0),
      entry("Send message (stream)", "2026-12-28T10:00:10.000Z", 1, "https://x/messages/stream"),
      entry("Agent Memory: Read conversation", "2026-12-28T10:00:20.000Z", null),
      entry("Send message (stream)", "2026-12-28T10:00:40.000Z", 2, "https://x/messages/stream"),
      entry("Turn usage (Data 360)", "2026-12-28T10:00:50.000Z", 1),
      entry("Agent Memory: Memories: Customer_Memory", "2026-12-28T10:00:55.000Z", null),
    ];
    const groups = groupWire(wire);
    expect(groups.map((g) => [g.turn, g.entries.map((e) => e.label)])).toEqual([
      [0, ["Agent Memory: Memories: Customer_Memory", "Start session"]],
      [1, ["Send message (stream)", "Agent Memory: Read conversation", "Turn usage (Data 360)"]],
      [2, ["Send message (stream)", "Agent Memory: Memories: Customer_Memory"]],
    ]);
  });
});

describe("what's new", () => {
  it("finds memories added since the chat began", () => {
    expect([...newMemoryIds(new Set(["a", "b"]), [{ memoryId: "a" }, { memoryId: "c" }])]).toEqual(["c"]);
  });
  it("picks the newest conversation the chat didn't start with", () => {
    const list = [
      { id: "old", startTime: "2026-12-01T00:00:00Z" },
      { id: "n1", startTime: "2026-12-28T10:00:00Z" },
      { id: "n2", startTime: "2026-12-28T10:05:00Z" },
    ];
    expect(agentConversation(new Set(["old"]), list)).toBe("n2");
    expect(agentConversation(new Set(["old", "n1", "n2"]), list)).toBeNull();
  });
});
