import { describe, expect, it } from "vitest";
import { suggestScenarios, type SuggestDeps } from "../server/suggest.ts";
import { CONTEXT_PACKS } from "../shared/memoryDemo.ts";
import { SfError } from "../server/salesforce.ts";

const input = { orgId: "org-1", customerId: "001X", customerName: "Ann Lee" };
const reply = JSON.stringify({
  customerScenarios: [
    {
      title: "Card for the move",
      earlier: null,
      today: "My card was declined again.",
      packs: ["Service_Case_Context"],
      lookFor: "Mentions the move.",
      cumulus: "Brief for Ann Lee (001X)",
      claude: "Prompt for Ann Lee (001X)",
      evidence: [{ memoryId: "m-1", label: "Denver move (Dec 28)" }],
    },
  ],
  bankerScenarios: [],
});

const deps = (over: Partial<SuggestDeps> = {}): SuggestDeps & { corpora: string[]; packsRead: string[] } => {
  const corpora: string[] = [];
  const packsRead: string[] = [];
  return {
    corpora,
    packsRead,
    readMemoryPage: async () => ({ memories: [{ memoryId: "m-1", content: "Moving to Denver", metadata: { created_date: "2026-12-28T10:00:00Z" } }] }),
    readPack: async (pack) => {
      packsRead.push(pack);
      return pack === "Service_Case_Context" ? [{ sourceType: "openCases", status: "SUCCESS", text: "openCases[1]{Id}\n  00001688" }] : [];
    },
    generate: async (corpus) => {
      corpora.push(corpus);
      return reply;
    },
    now: () => new Date("2026-12-31T17:42:00Z"),
    ...over,
  };
};

describe("suggestScenarios", () => {
  it("reads memories and all 9 packs, then returns the checked set", async () => {
    const d = deps();
    const set = await suggestScenarios(input, d);
    expect(d.packsRead.sort()).toEqual(CONTEXT_PACKS.map((p) => p.name).sort());
    expect(d.corpora[0]).toContain("Customer: Ann Lee (account ID 001X)");
    expect(set).toMatchObject({ orgId: "org-1", customerId: "001X", customerName: "Ann Lee", createdAt: "2026-12-31T17:42:00.000Z", trimmed: false });
    expect(set.customer.map((s) => s.title)).toEqual(["Card for the move"]);
    expect(set.gaps).toHaveLength(8);
  });

  // A stuck read must not hold the Suggest button for minutes: past the limit it counts as a failed source.
  it("gives up on a read that hangs and names it as a gap", async () => {
    const hang = () => new Promise<never>(() => undefined);
    const d = deps({ readTimeoutMs: 20, readPack: async (pack) => (pack === "Client_Goals_Context" ? hang() : deps().readPack(pack)) });
    const set = await suggestScenarios(input, d);
    expect(set.gaps).toContain("Client_Goals_Context didn't respond");
    const stuckMemories = deps({ readTimeoutMs: 20, readMemoryPage: hang });
    await expect(suggestScenarios(input, stuckMemories)).rejects.toThrow("Nothing in the profile supports a scenario.");
  });

  // The first Agent Memory call signs in; reading memories first lets the 9 pack reads reuse that sign-in.
  it("reads memories before the packs", async () => {
    const order: string[] = [];
    const d = deps({
      readMemoryPage: async () => { await new Promise((r) => setTimeout(r, 5)); order.push("memories"); return { memories: [] }; },
      readPack: async (p) => { order.push(p); return []; },
    });
    await suggestScenarios(input, d).catch(() => undefined);
    expect(order[0]).toBe("memories");
  });

  it("keeps going when some reads fail and notes the gaps", async () => {
    const d = deps({ readPack: async (p) => { if (p === "Transaction_Activity_Context") throw new Error("timeout"); return []; } });
    const set = await suggestScenarios(input, d);
    expect(set.gaps).toContain("Transaction_Activity_Context didn't respond");
  });

  it("fails when every read fails", async () => {
    const fail = async () => { throw new Error("down"); };
    const d = deps({ readMemoryPage: fail, readPack: fail });
    await expect(suggestScenarios(input, d)).rejects.toThrow("None of the profile reads worked");
    expect(d.corpora).toHaveLength(0);
  });

  it("doesn't call the template when the profile holds nothing", async () => {
    const d = deps({ readMemoryPage: async () => ({ memories: [] }), readPack: async () => [] });
    await expect(suggestScenarios(input, d)).rejects.toThrow("Nothing in the profile supports a scenario");
    expect(d.corpora).toHaveLength(0);
  });

  it("treats items that didn't succeed as no data", async () => {
    const d = deps({ readMemoryPage: async () => ({ memories: [] }), readPack: async () => [{ sourceType: "openCases", status: "ERROR", text: "boom" }] });
    await expect(suggestScenarios(input, d)).rejects.toThrow("Nothing in the profile supports a scenario");
  });

  it("reports a template failure", async () => {
    const d = deps({ generate: async () => { throw new Error("it returned no text"); } });
    await expect(suggestScenarios(input, d)).rejects.toThrow("The template call failed: it returned no text");
  });

  // A missing template or permission is an answer from Salesforce, not silence: keep the status so the route says so.
  it("keeps Salesforce's status when the template call is refused", async () => {
    const d = deps({ generate: async () => { throw new SfError("NOT_FOUND: no such template", 404, null); } });
    const err = await suggestScenarios(input, d).catch((e) => e);
    expect(err).toBeInstanceOf(SfError);
    expect(err).toMatchObject({ status: 404, message: "The template call failed (HTTP 404): NOT_FOUND: no such template" });
  });

  it("says when the template ran out of time", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const d = deps({ generate: async () => { throw timeout; } });
    await expect(suggestScenarios(input, d)).rejects.toThrow("The template didn't reply in time.");
  });

  it("reads every memory page", async () => {
    const tokens: (string | undefined)[] = [];
    const d = deps({
      readMemoryPage: async (token) => {
        tokens.push(token);
        return token
          ? { memories: [{ memoryId: "m-2", content: "Second page", metadata: { created_date: "2026-12-01T00:00:00Z" } }] }
          : { memories: [{ memoryId: "m-1", content: "First page", metadata: { created_date: "2026-12-28T00:00:00Z" } }], nextPageToken: "p2" };
      },
    });
    await suggestScenarios(input, d);
    expect(tokens).toEqual([undefined, "p2"]);
    expect(d.corpora[0]).toContain("[memory m-2]");
  });

  // Page 1 loaded is page 1 known: a failure after it shouldn't throw that away.
  it("keeps the memory pages that loaded when a later one fails", async () => {
    const d = deps({
      readMemoryPage: async (token) => {
        if (token) throw new Error("500");
        return { memories: [{ memoryId: "m-1", content: "Moving to Denver", metadata: { created_date: "2026-12-28T10:00:00Z" } }], nextPageToken: "p2" };
      },
    });
    const set = await suggestScenarios(input, d);
    expect(set.customer).toHaveLength(1);
    expect(set.gaps).toContain("Some memories didn't load");
    expect(set.gaps).not.toContain("Memories didn't load");
  });

  it("reports when no customer scenario passes the evidence check", async () => {
    const d = deps({ generate: async () => JSON.stringify({ customerScenarios: [], bankerScenarios: [] }) });
    await expect(suggestScenarios(input, d)).rejects.toThrow("Nothing in the profile supports a scenario");
  });

  it("reports a reply that isn't JSON", async () => {
    const d = deps({ generate: async () => "Sorry." });
    await expect(suggestScenarios(input, d)).rejects.toThrow("The template's reply wasn't valid JSON");
  });
});
