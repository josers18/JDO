import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CLAUDE_INSTRUCTIONS,
  CONTEXT_PACKS,
  KNOWN_CUSTOMERS,
  SCENARIOS,
  TOPICS,
  actionLabel,
  agentConversation,
  describeWire,
  GREETING,
  fillPrompt,
  firstMessage,
  greetingTurn,
  isGreeting,
  groupWire,
  initials,
  newMemoryIds,
  packOf,
  scenariosMarkdown,
  sessionVariables,
  shownTurn,
  startFailure,
  stepKind,
  stepTitle,
  stripLead,
  turnSteps,
  wireKpis,
} from "../shared/memoryDemo.ts";
import type { Message, WireEntry } from "../shared/types.ts";

const entry = (label: string, startedAt: string, turn: number | null, url = "https://x/y"): WireEntry => ({
  id: `${label}-${startedAt}`, turn, label, startedAt, method: "POST", url, requestHeaders: {},
});

describe("topics", () => {
  it("offers several statements in every category", () => {
    expect(Object.keys(TOPICS).length).toBeGreaterThanOrEqual(8);
    for (const lines of Object.values(TOPICS)) expect(lines.length).toBeGreaterThanOrEqual(3);
  });

  it("never repeats a statement, since the panel keys its buttons on the text", () => {
    const all = Object.values(TOPICS).flat();
    expect(new Set(all).size).toBe(all.length);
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

describe("pinned customers", () => {
  it("pins the three Morris accounts with only an ID and a name, none of them restricted", () => {
    expect(KNOWN_CUSTOMERS.map((c) => c.name)).toEqual(["Nigel E Morris", "Julie Morris", "Rachel E Morris"]);
    for (const c of KNOWN_CUSTOMERS) expect(Object.keys(c).sort()).toEqual(["id", "name"]);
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

  it("names each request the agent carried out by its progress message", () => {
    expect(actionLabel("Placing a travel notice...")).toBe("Placed a travel notice");
    expect(actionLabel("Opening a dispute...")).toBe("Opened a dispute");
    expect(actionLabel("Updating your case...")).toBe("Updated your case");
    expect(actionLabel("Changing your alert settings...")).toBe("Changed alert settings");
    expect(actionLabel("Requesting an advisor review...")).toBe("Requested an advisor review");
    expect(actionLabel("Recording the note...")).toBeUndefined();
    expect(stepKind("Placing a travel notice...")).toBe("action");
    expect(stepKind("Recording the note...")).toBe("write");
  });

  it("maps each v15 progress message to its pack", () => {
    expect(packOf("Checking your cases...")).toBe("Service_Case_Context");
    expect(packOf("Checking your accounts...")).toBe("Financial_Accounts_Context");
    expect(packOf("Checking your recent transactions...")).toBe("Transaction_Activity_Context");
    expect(packOf("Checking your contact details...")).toBe("Contact_Points_Context");
    expect(packOf("Checking your retirement plan...")).toBe("Wealth_Client_Context");
    expect(packOf("Checking your goals...")).toBe("Client_Goals_Context");
    expect(packOf("Loading customer context...")).toBeUndefined();
  });

  it("titles steps in the past tense", () => {
    expect(stepTitle("Checking your cases...")).toBe("Checked your cases");
    expect(stepTitle("Loading customer context...")).toBe("Read what they said before");
    expect(stepTitle("Recording the note...")).toBe("Saved a note to Agent Memory");
    expect(stepTitle("Updating your case...")).toBe("Updated your case");
    expect(stepTitle("Something new...")).toBe("Something new");
  });

  it("counts pack checks as reads", () => {
    expect(stepKind("Checking your goals...")).toBe("read");
    expect(stepKind("Checking your contact details...")).toBe("read");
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

describe("turn steps", () => {
  const stream = (turn: number, at: string, trace: string, labels: string[], durationMs: number): WireEntry => ({
    ...entry("Send message", at, turn, "https://x/agent/v1/sessions/1/messages/stream"),
    durationMs,
    streamEvents: labels.map((label, i) => ({ t: i, event: "PROGRESS", data: { originEventId: "1000", timestamp: 1000 + i * 100, traceId: trace, message: { type: "ProgressIndicator", message: label } } })),
  });
  const wire = [
    entry("Agent Memory: Memories: Customer_Memory", "2026-01-01T00:00:00Z", null),
    stream(1, "2026-01-01T00:00:01Z", "t1", ["Loading customer context...", "Recording the note..."], 8000),
    stream(2, "2026-01-01T00:01:00Z", "t2", ["Loading customer context..."], 4000),
  ];

  it("counts turns, calls, reads, writes and the average reply", () => {
    const k = wireKpis(wire, () => undefined);
    expect(k).toMatchObject({ turns: 2, calls: 3, contextReads: 2, memoryWrites: 1, avgReplyMs: 6000 });
  });

  it("sums only the tokens that have landed and says how many turns they cover", () => {
    const k = wireKpis(wire, (t) => (t === "t1" ? 1200 : undefined));
    expect(k).toMatchObject({ tokens: 1200, tokenTurns: 1, tokensPending: true });
    expect(wireKpis(wire, () => 600)).toMatchObject({ tokens: 1200, tokenTurns: 2, tokensPending: false });
  });

  it("lists the requests a turn carried out, without counting them as memory writes", () => {
    const approved = stream(3, "2026-01-01T00:02:00Z", "t3", ["Loading customer context...", "Updating your case...", "Recording the note..."], 5000);
    expect(turnSteps(approved)).toMatchObject({ read: true, wrote: true, actions: ["Updated your case"] });
    expect(turnSteps(wire[1]!).actions).toEqual([]);
    expect(wireKpis([approved], () => undefined)).toMatchObject({ contextReads: 1, memoryWrites: 1 });
  });

  it("has nothing to average before the first turn", () => {
    expect(wireKpis([], () => undefined)).toMatchObject({ turns: 0, calls: 0, avgReplyMs: null, tokens: 0 });
  });

  it("leaves the greeting out of turns and replies but counts its calls and tokens", () => {
    const k = wireKpis(wire, (t) => (t === "t1" ? 1200 : undefined), 1);
    expect(k).toMatchObject({ turns: 1, calls: 3, avgReplyMs: 4000, tokens: 1200, tokenTurns: 1, tokensPending: true });
    expect(wireKpis(wire.slice(0, 2), () => 900, 1)).toMatchObject({ turns: 0, tokens: 900, tokensPending: false });
  });
});

describe("scenarios", () => {
  const customerPacks = CONTEXT_PACKS.filter((p) => p.audience === "customer").map((p) => p.name);

  it("has unique ids", () => {
    const ids = SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every customer scenario a seed and a request", () => {
    for (const s of SCENARIOS.filter((s) => s.audience === "customer")) {
      expect(s.earlier.length, s.id).toBeGreaterThanOrEqual(1);
      expect(s.today, s.id).not.toBe("");
    }
  });

  it("uses only customer-safe packs in customer scenarios", () => {
    expect(customerPacks).toHaveLength(6);
    for (const s of SCENARIOS.filter((s) => s.audience === "customer"))
      for (const p of s.packs) expect(customerPacks, s.id).toContain(p);
  });

  it("answers retirement from the wealth pack only", () => {
    expect(SCENARIOS.find((s) => s.title === "Retirement check-in")?.packs).toEqual(["Wealth_Client_Context"]);
  });

  it("keeps names, amounts and case numbers out of the lines shown for any customer", () => {
    for (const s of SCENARIOS)
      for (const line of [...s.earlier, s.today, s.lookFor])
        for (const bad of [/\$\d/, /\b0000\d{4}\b/, /Nigel|Morris|Rachel|Julie/]) expect(line, s.id).not.toMatch(bad);
  });

  it("fills the name and account ID", () => {
    expect(fillPrompt("{name} ({accountId})", { name: "Ann Lee", id: "001X" })).toBe("Ann Lee (001X)");
  });

  it("fills literally, with no second substitution", () => {
    expect(fillPrompt("{name}", { name: "A $& {accountId}", id: "001X" })).toBe("A $& {accountId}");
  });

  it("names every pack in the Claude instructions", () => {
    expect(CONTEXT_PACKS).toHaveLength(9);
    for (const p of CONTEXT_PACKS) expect(CLAUDE_INSTRUCTIONS).toContain(p.name);
  });

  // d360_agent_context_get errors without dataNeeds, so the instructions must name each pack's.
  it("lists each pack's data needs with the account_id parameter", () => {
    expect(CLAUDE_INSTRUCTIONS).toContain("`dataNeeds`");
    expect(CLAUDE_INSTRUCTIONS).toContain("`account_id`");
    for (const p of CONTEXT_PACKS) {
      expect(p.dataNeeds.length).toBeGreaterThan(0);
      expect(CLAUDE_INSTRUCTIONS).toContain(`\`${p.name}\`: ${p.covers}. Data needs: ${p.dataNeeds.join(", ")}`);
    }
  });
});

describe("scenarios docs page", () => {
  it("matches the library; run npm run docs:scenarios after changing SCENARIOS", () => {
    expect(readFileSync(new URL("../docs/context-pack-scenarios.md", import.meta.url), "utf8")).toBe(scenariosMarkdown());
  });
});

describe("session variables", () => {
  it("passes the customer's ID and first name to the agent", () => {
    expect(sessionVariables({ id: "001am00000qvjsGAAQ", name: "Nigel E Morris" })).toEqual([
      { name: "individual_id", type: "Text", value: "001am00000qvjsGAAQ" },
      { name: "customer_first_name", type: "Text", value: "Nigel" },
    ]);
  });

  it("sends a blank first name when there is no name", () => {
    expect(sessionVariables({ id: "001am00000qvjsGAAQ", name: "  " })[1]).toEqual({ name: "customer_first_name", type: "Text", value: "" });
  });
});

describe("start failure", () => {
  const conv = (status: "live" | "ended", messages: Message[] = []) => ({ status, messages });
  const err = (text: string): Message => ({ id: "e0", role: "error", turn: 0, createdAt: "", parts: [{ kind: "text", markdown: text }] });

  it("is nothing when the session opened", () => {
    expect(startFailure(conv("live"))).toBeNull();
  });

  it("gives the server's reason when the session did not open, so the greeting is not sent", () => {
    expect(startFailure(conv("ended", [err("Could not start session: Agent API 401")]))).toBe("Could not start session: Agent API 401");
    expect(startFailure(conv("ended"))).toBe("Could not start the conversation.");
  });
});

describe("greeting turn", () => {
  const said = (turn: number, text: string): Message => ({ id: `u${turn}`, role: "user", turn, createdAt: "", parts: [{ kind: "text", markdown: text }] });

  it("finds the turn that started the conversation", () => {
    expect(greetingTurn([said(1, GREETING), said(2, "Hi")])).toBe(1);
    expect(greetingTurn([said(1, "Hi")])).toBeNull();
  });

  it("has no greeting turn when the greeting failed and the customer's first message shared its turn", () => {
    const failed: Message = { id: "e1", role: "error", turn: 1, createdAt: "", parts: [{ kind: "text", markdown: "Agent API 500" }] };
    expect(greetingTurn([said(1, GREETING), failed, said(1, "I lost my card")])).toBeNull();
  });

  it("knows the greeting message by its text, not its turn", () => {
    expect(isGreeting(said(1, GREETING))).toBe(true);
    expect(isGreeting(said(1, "I lost my card"))).toBe(false);
    expect(isGreeting({ ...said(1, GREETING), role: "agent" })).toBe(false);
  });

  it("numbers the customer's turns from 1 after the greeting", () => {
    expect(shownTurn(3, 1)).toBe(2);
    expect(shownTurn(1, 1)).toBe(1);
    expect(shownTurn(3, null)).toBe(3);
  });
});
