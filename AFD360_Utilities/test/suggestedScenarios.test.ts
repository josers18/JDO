import { describe, expect, it } from "vitest";
import {
  BANKER_PACK_NAMES,
  CUSTOMER_PACK_NAMES,
  buildCorpus,
  checkEvidence,
  evidenceLine,
  memoryRef,
  parseSuggestions,
  type PackRead,
} from "../shared/suggestedScenarios.ts";
import type { MemoryItem } from "../shared/agentMemory.ts";

const memory = (id: string, date: string, content = `note ${id}`): MemoryItem => ({ memoryId: id, content, metadata: { created_date: date } });

const cases: PackRead = {
  pack: "Service_Case_Context",
  status: "ok",
  items: [
    {
      sourceType: "openCases",
      status: "SUCCESS",
      text: "openCases[2]{ssot__CaseNumber__c,ssot__Subject__c}\n  00001688,Lost Credit Card\n  00001690,Direct Deposit Not Showing",
    },
  ],
};
const interactions: PackRead = {
  pack: "Interaction_History_Context",
  status: "ok",
  items: [{ sourceType: "recentInteractions", status: "SUCCESS", text: "recentInteractions[1]{Id,Summary}\n  INT-77,Called about fees" }],
};

const base = { name: "Ann Lee", id: "001X", today: "2026-12-31" };
const corpus = () => buildCorpus({ ...base, memories: [memory("m-1", "2026-12-28T10:00:00Z", "Moving to Denver")], packs: [cases, interactions] });

const customerRaw = (over: Record<string, unknown> = {}) => ({
  title: "Card for the move",
  earlier: null,
  today: "My card was declined again.",
  packs: ["Service_Case_Context"],
  lookFor: "Mentions the move.",
  cumulus: "Brief for Ann Lee (001X)",
  claude: "Prompt for Ann Lee (001X)",
  evidence: [
    { memoryId: "m-1", label: "Denver move (Dec 28)" },
    { pack: "Service_Case_Context", record: "00001688", label: "case 00001688" },
  ],
  ...over,
});
const bankerRaw = (over: Record<string, unknown> = {}) => ({
  title: "Prep the call",
  cumulus: "Cumulus ask",
  claude: "Claude ask",
  packs: ["Interaction_History_Context"],
  lookFor: "Lists the fees call.",
  evidence: [{ pack: "Interaction_History_Context", record: "INT-77", label: "fees call" }],
  ...over,
});

describe("pack names", () => {
  it("splits the 9 packs into 6 customer and 3 banker packs", () => {
    expect(CUSTOMER_PACK_NAMES).toHaveLength(6);
    expect(BANKER_PACK_NAMES).toEqual(["Interaction_History_Context", "Customer_Satisfaction_Context", "Retail_Client_Context"]);
  });
});

describe("buildCorpus", () => {
  it("opens with the customer's name and account ID", () => {
    expect(corpus().text.split("\n")[0]).toBe("Customer: Ann Lee (account ID 001X)");
  });

  it("lists each memory with its ID and date, newest first", () => {
    const c = buildCorpus({ ...base, memories: [memory("old", "2026-01-02T00:00:00Z"), memory("new", "2026-12-20T00:00:00Z")], packs: [] });
    const a = c.text.indexOf("[memory new] 2026-12-20: note new");
    const b = c.text.indexOf("[memory old] 2026-01-02: note old");
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect([...c.memoryIds].sort()).toEqual(["new", "old"]);
  });

  it("keeps the newest 50 memories and marks the corpus trimmed", () => {
    const many = Array.from({ length: 55 }, (_, i) => memory(`m${i}`, new Date(Date.UTC(2026, 0, 1 + i)).toISOString()));
    const c = buildCorpus({ ...base, memories: many, packs: [] });
    expect(c.memoryIds.size).toBe(50);
    expect(c.memoryIds.has("m54")).toBe(true);
    expect(c.memoryIds.has("m0")).toBe(false);
    expect(c.trimmed).toBe(true);
  });

  it("keeps the header and the first 15 rows of each data need", () => {
    const rows = Array.from({ length: 20 }, (_, i) => `  R${String(i).padStart(2, "0")},x`).join("\n");
    const pack: PackRead = { pack: "Transaction_Activity_Context", status: "ok", items: [{ sourceType: "recentTransactions", text: `recentTransactions[20]{Id,Amt}\n${rows}` }] };
    const c = buildCorpus({ ...base, memories: [], packs: [pack] });
    const text = c.packText.get("Transaction_Activity_Context") ?? "";
    expect(text).toContain("recentTransactions[20]{Id,Amt}");
    expect(text).toContain("R14,x");
    expect(text).not.toContain("R15,x");
    expect(c.trimmed).toBe(true);
  });

  it("is not trimmed when everything fits", () => {
    expect(corpus().trimmed).toBe(false);
  });

  // A later memory page failing keeps the pages that loaded and says the list may be short.
  it("names memories that only partly loaded", () => {
    const c = buildCorpus({ ...base, memories: [memory("m-1", "2026-12-28T10:00:00Z")], memoriesPartial: true, packs: [] });
    expect(c.memoryIds.has("m-1")).toBe(true);
    expect(c.gaps).toEqual(["Some memories didn't load"]);
    expect(c.text).toContain("- Memories: only some loaded; there may be more");
  });

  it("names failed and empty sources so absence isn't read as evidence", () => {
    const c = buildCorpus({
      ...base,
      memories: null,
      packs: [
        { pack: "Transaction_Activity_Context", status: "failed", items: [], error: "timeout" },
        { pack: "Client_Goals_Context", status: "empty", items: [] },
        cases,
      ],
    });
    expect(c.gaps).toEqual(["Memories didn't load", "Transaction_Activity_Context didn't respond", "Client_Goals_Context had no data"]);
    expect(c.text).toContain("## Sources with no data");
    expect(c.text).toContain("- Memories: failed to load");
    expect(c.text).toContain("- Transaction_Activity_Context: failed to load");
    expect(c.text).toContain("- Client_Goals_Context: returned no records");
  });

  it("marks each pack as a customer or banker pack", () => {
    const t = corpus().text;
    expect(t).toContain("## Service_Case_Context (customer pack)");
    expect(t).toContain("## Interaction_History_Context (banker pack)");
  });

  it("hasFacts is false with no memories and no pack data", () => {
    const none = buildCorpus({ ...base, memories: [], packs: [{ pack: "Client_Goals_Context", status: "empty", items: [] }] });
    expect(none.hasFacts).toBe(false);
    expect(corpus().hasFacts).toBe(true);
  });
});

describe("parseSuggestions", () => {
  const json = JSON.stringify({ customerScenarios: [customerRaw()], bankerScenarios: [bankerRaw()] });

  it("parses plain JSON", () => {
    expect(parseSuggestions(json).customer).toHaveLength(1);
  });

  it("parses fenced JSON and JSON after prose", () => {
    expect(parseSuggestions("```json\n" + json + "\n```").banker).toHaveLength(1);
    expect(parseSuggestions("Here you go: " + json + " Thanks").customer).toHaveLength(1);
  });

  it("treats missing lists as empty", () => {
    expect(parseSuggestions("{}")).toEqual({ customer: [], banker: [] });
  });

  it("throws on a reply that isn't JSON", () => {
    expect(() => parseSuggestions("Sorry, I can't help.")).toThrow("the template's reply wasn't valid JSON");
  });

  // Prose around the JSON can hold braces of its own; the first and last brace then frame something that isn't JSON.
  it("finds the JSON when the prose around it holds braces", () => {
    expect(parseSuggestions("Using {corpus} as given: " + json + " (see {notes})").customer).toHaveLength(1);
    expect(parseSuggestions("Note {a}.\n```json\n" + json + "\n```\nDone {b}.").banker).toHaveLength(1);
  });

  it("reads braces inside JSON strings as text", () => {
    const tricky = JSON.stringify({ customerScenarios: [customerRaw({ today: "Why is {this} } here?" })], bankerScenarios: [] });
    expect(parseSuggestions("Here: " + tricky + " {end}").customer[0]).toMatchObject({ today: "Why is {this} } here?" });
  });
});

describe("checkEvidence", () => {
  const check = (customer: unknown[], banker: unknown[] = []) => checkEvidence({ customer, banker }, corpus());

  it("keeps a scenario whose memory and pack records were read, and gives it an id", () => {
    const r = check([customerRaw()]);
    expect(r.customer).toHaveLength(1);
    expect(r.customer[0]).toMatchObject({ id: "c1", earlier: null, title: "Card for the move" });
    expect(r.customer[0].evidence).toEqual([
      { kind: "memory", id: "m-1", label: "Denver move (Dec 28)" },
      { kind: "pack", pack: "Service_Case_Context", record: "00001688", label: "case 00001688" },
    ]);
  });

  it("drops a scenario with no evidence", () => {
    expect(check([customerRaw({ evidence: [] })]).customer).toHaveLength(0);
  });

  it("drops a scenario citing a memory it didn't read", () => {
    expect(check([customerRaw({ evidence: [{ memoryId: "m-9", label: "x" }] })]).customer).toHaveLength(0);
  });

  it("drops a scenario citing a record that isn't in that pack", () => {
    const ev = [{ memoryId: "m-1", label: "x" }, { pack: "Service_Case_Context", record: "00009999", label: "y" }];
    expect(check([customerRaw({ evidence: ev })]).customer).toHaveLength(0);
    const wrongPack = [{ memoryId: "m-1", label: "x" }, { pack: "Financial_Accounts_Context", record: "00001688", label: "y" }];
    expect(check([customerRaw({ evidence: wrongPack })]).customer).toHaveLength(0);
  });

  it("matches records case-insensitively and rejects short or absent records", () => {
    const ok = [{ memoryId: "m-1", label: "x" }, { pack: "Service_Case_Context", record: " lost credit card ", label: "y" }];
    expect(check([customerRaw({ evidence: ok })]).customer).toHaveLength(1);
    for (const record of ["00", "", undefined]) {
      const ev = [{ memoryId: "m-1", label: "x" }, { pack: "Service_Case_Context", record, label: "y" }];
      expect(check([customerRaw({ evidence: ev })]).customer, String(record)).toHaveLength(0);
    }
  });

  describe("records cited as values from one row", () => {
    const wealth: PackRead = {
      pack: "Wealth_Client_Context",
      status: "ok",
      items: [
        { sourceType: "financialPlan", text: "financialPlan[1]{monte_carlo_success_pct__c,retirement_target_age__c}\n  87.080000000000000000,62" },
        { sourceType: "recentTrades", text: "recentTrades[2]{Date,Name,Side}\n  2026-12-29,Prudential Financial, Inc.,Buy\n  2026-12-01,Apple Inc.,Sell" },
      ],
    };
    const c = buildCorpus({ ...base, memories: [], packs: [wealth] });
    const banker = (record: string) => checkEvidence({ customer: [], banker: [bankerRaw({ packs: [], evidence: [{ pack: "Wealth_Client_Context", record, label: "x" }] })] }, c).banker;

    it("matches field: value pairs from one row", () => {
      expect(banker("monte_carlo_success_pct__c: 87.08, retirement_target_age__c: 62")).toHaveLength(1);
    });

    it("matches a subset of one row's values, commas inside values included", () => {
      expect(banker("2026-12-29, Prudential Financial, Inc., Buy")).toHaveLength(1);
    });

    it("rejects values spread across different rows", () => {
      expect(banker("Prudential Financial, Sell")).toHaveLength(0);
    });

    it("rejects field names alone", () => {
      expect(banker("monte_carlo_success_pct__c:")).toHaveLength(0);
    });
  });

  describe("records cited loosely", () => {
    const keep = (record: string) => check([customerRaw({ evidence: [{ memoryId: "m-1", label: "x" }, { pack: "Service_Case_Context", record, label: "y" }] })]).customer;

    it("rejects a made-up identifier in front of a colon", () => {
      expect(keep("Case 00009999: Lost Credit Card")).toHaveLength(0);
      expect(keep("INC-1: Lost Credit Card")).toHaveLength(0);
    });

    it("matches a record cited with extra spaces", () => {
      expect(keep(" Lost  Credit   Card")).toHaveLength(1);
    });

    it("matches a leading word in front of an exact cell", () => {
      expect(keep("Case 00001688")).toHaveLength(1);
      expect(keep("Case: 00001688")).toHaveLength(1);
      expect(keep("Case 0000168")).toHaveLength(0);
    });

    it("strips a field name that matches a column, written plainly", () => {
      expect(keep("Case number: 00001688")).toHaveLength(1);
      expect(keep("Subject: Lost Credit Card, CaseNumber: 00001688")).toHaveLength(1);
    });

    // A short value such as "Inc" or "2026" sits inside almost any row, so it must be a whole cell.
    it("needs a short value to be a whole cell", () => {
      const wealth: PackRead = {
        pack: "Wealth_Client_Context",
        status: "ok",
        items: [{ sourceType: "recentTrades", text: "recentTrades[1]{Date,Name,Side,Age}\n  2026-12-29,Prudential Financial Inc,Buy,62" }],
      };
      const c = buildCorpus({ ...base, memories: [], packs: [wealth] });
      const banker = (record: string) => checkEvidence({ customer: [], banker: [bankerRaw({ packs: [], evidence: [{ pack: "Wealth_Client_Context", record, label: "x" }] })] }, c).banker;
      expect(banker("Inc")).toHaveLength(0);
      expect(banker("2026")).toHaveLength(0);
      expect(banker("Date: 2026")).toHaveLength(0);
      expect(banker("Buy")).toHaveLength(1);
      expect(banker("Age: 62, Side: Buy")).toHaveLength(1);
      expect(banker("Prudential")).toHaveLength(1);
    });

    it("strips a key of a JSON row", () => {
      const json: PackRead = { pack: "Contact_Points_Context", status: "ok", items: [{ sourceType: "x", text: '{"City":"San Jose","Tier":"Gold"}' }] };
      const c = buildCorpus({ ...base, memories: [memory("m-1", "2026-12-28T10:00:00Z")], packs: [json] });
      const ev = (record: string) => [{ memoryId: "m-1", label: "x" }, { pack: "Contact_Points_Context", record, label: "y" }];
      expect(checkEvidence({ customer: [customerRaw({ evidence: ev("City: San Jose") })], banker: [] }, c).customer).toHaveLength(1);
      expect(checkEvidence({ customer: [customerRaw({ evidence: ev("Branch 12: San Jose") })], banker: [] }, c).customer).toHaveLength(0);
    });
  });

  it("drops a customer scenario that cites or relies on a banker pack", () => {
    const ev = [{ memoryId: "m-1", label: "x" }, { pack: "Interaction_History_Context", record: "INT-77", label: "y" }];
    expect(check([customerRaw({ evidence: ev })]).customer).toHaveLength(0);
    expect(check([customerRaw({ packs: ["Interaction_History_Context"] })]).customer).toHaveLength(0);
  });

  it("keeps a banker scenario citing a banker pack", () => {
    expect(check([], [bankerRaw()]).banker).toMatchObject([{ id: "b1", title: "Prep the call" }]);
  });

  it("drops a memory-less scenario with no Earlier line", () => {
    const ev = [{ pack: "Service_Case_Context", record: "00001688", label: "case" }];
    expect(check([customerRaw({ evidence: ev })]).customer).toHaveLength(0);
    expect(check([customerRaw({ evidence: ev, earlier: "My card was lost last week." })]).customer).toHaveLength(1);
  });

  it("drops a scenario missing its Today line or prompts", () => {
    expect(check([customerRaw({ today: "" })]).customer).toHaveLength(0);
    expect(check([customerRaw({ cumulus: 3 })]).customer).toHaveLength(0);
    expect(check([], [bankerRaw({ claude: "" })]).banker).toHaveLength(0);
  });

  it("keeps at most 5 customer and 3 banker scenarios", () => {
    const r = check(Array.from({ length: 7 }, () => customerRaw()), Array.from({ length: 4 }, () => bankerRaw()));
    expect(r.customer.map((s) => s.id)).toEqual(["c1", "c2", "c3", "c4", "c5"]);
    expect(r.banker).toHaveLength(3);
  });

  it("ignores entries that aren't objects", () => {
    expect(check([null, "x", customerRaw()]).customer).toHaveLength(1);
  });
});

describe("evidence display", () => {
  const [s] = checkEvidence({ customer: [customerRaw()], banker: [] }, corpus()).customer;

  it("joins the labels with their source", () => {
    expect(evidenceLine(s.evidence)).toBe("Memory: Denver move (Dec 28) · Service_Case_Context: case 00001688");
  });

  it("finds the memory a memory-based scenario rests on", () => {
    expect(memoryRef(s)).toEqual({ kind: "memory", id: "m-1", label: "Denver move (Dec 28)" });
    expect(memoryRef({ ...s, earlier: "Something earlier." })).toBeUndefined();
  });
});
