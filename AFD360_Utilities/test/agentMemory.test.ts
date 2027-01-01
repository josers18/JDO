import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  SAFE_CATEGORY,
  SAFE_ID,
  appendMemoryPage,
  contextBody,
  contextItems,
  conversationBody,
  entriesBody,
  memoryItems,
  personAccountSoql,
  pruneContextItems,
  pruneEntry,
  sessionBody,
} from "../shared/agentMemory.ts";
import { jwtAssertion } from "../server/agentMemory.ts";

const now = new Date("2026-12-17T10:00:00.000Z");

describe("agent memory bodies", () => {
  it("builds a conversation the way the SDK does", () => {
    const b = conversationBody({ conversationId: "afd-1", ownerId: "001X", name: "Chat" });
    expect(b).toMatchObject({ conversationId: "afd-1", conversationOwnerId: "001X", ownerType: "individual", channel: { type: "web", id: "agent-sdk" } });
    expect(b.variable).toMatchObject({ ConversationState: "ACTIVE", ExternalRecordId: "ext-afd-1" });
  });

  it("puts the customer in the session as its owner", () => {
    expect(sessionBody({ sessionId: "s", ownerId: "001X", now }).participants[0]).toMatchObject({ id: "001X", type: "individual", role: "owner", endTime: null });
  });

  it("orders entries a second apart and pairs each agent reply with the message before it", () => {
    const { entries } = entriesBody({
      sessionId: "s", ownerId: "001X", agentId: "Agent_A", now,
      turns: [{ role: "user", text: "hi" }, { role: "agent", text: "hello" }, { role: "user", text: "more" }],
    });
    expect(entries.map((e) => [e.type, e.role, e.participantId, e.timestamp])).toEqual([
      ["user_message", "owner", "001X", "2026-12-17T10:00:00.000Z"],
      ["agent_response", "participant", "Agent_A", "2026-12-17T10:00:01.000Z"],
      ["user_message", "owner", "001X", "2026-12-17T10:00:02.000Z"],
    ]);
    expect(entries[0].interactionId).toBe(entries[1].interactionId);
    expect(entries[2].interactionId).not.toBe(entries[0].interactionId);
  });

  it("scopes the context to a pack only when one is named", () => {
    const base = { conversationId: "c", ownerId: "001X", agentId: "Agent_A" };
    expect(contextBody(base)).not.toHaveProperty("context_pack");
    expect(contextBody({ ...base, pack: "Account_Profile_Context", params: { account_id: "001X" } })).toMatchObject({ context_pack: "Account_Profile_Context", params: { account_id: "001X" } });
  });
});

describe("agent memory readers", () => {
  it("reads a pack entry as text and a default source by its remaining fields", () => {
    expect(contextItems({ userContext: [{ entry: "Need[1]{a}\n 1", sourceType: "Need", status: "SUCCESS" }, { sourceType: "facts", status: "SUCCESS", content: "x" }] })).toEqual([
      { sourceType: "Need", status: "SUCCESS", text: "Need[1]{a}\n 1" },
      { sourceType: "facts", status: "SUCCESS", text: JSON.stringify({ content: "x" }, null, 2) },
    ]);
    expect(contextItems(undefined)).toEqual([]);
  });

  it("takes the source conversation and confidence from live-shape metadata", () => {
    const metadata = {
      created_date: "2026-12-18T19:58:45.927Z",
      agent_identifier: "Customer_Context_Agent",
      valid_to_timestamp: "2027-03-18T19:58:43.586Z",
      confidence_score: "0.96",
      provenance: "inferred",
      extractorModel: "llmgateway__OpenAIGPT51",
      sourceMessageIds: "01a28abb-54bb-7cb1-a84f-21207734fef8",
      sessionIds: "afd-0e92ced614",
      conversationIds: "afd-0e92ced614",
    };
    const { memories } = memoryItems({ memories: [{ memoryId: "m1", content: "x", metadata }] });
    expect(memories[0]).toMatchObject({ conversationId: "afd-0e92ced614", confidence: 0.96, metadata });
  });

  it("uses the first of several conversation ids", () => {
    const { memories } = memoryItems({ memories: [{ memoryId: "m1", content: "x", metadata: { conversationIds: "afd-1, afd-2" } }] });
    expect(memories[0].conversationId).toBe("afd-1");
  });

  it("passes the next page token through", () => {
    const out = memoryItems({ memories: [{ memoryId: "m1", content: "x" }], totalCount: 120, nextPageToken: "tok-2" });
    expect(out.nextPageToken).toBe("tok-2");
  });

  it("omits the token on the last page", () => {
    const out = memoryItems({ memories: [], totalCount: 0 });
    expect(out.nextPageToken).toBeUndefined();
  });

  it("omits confidence when confidence_score is not numeric", () => {
    const { memories } = memoryItems({ memories: [{ memoryId: "m1", content: "x", metadata: { confidence_score: "high" } }] });
    expect(memories[0].confidence).toBeUndefined();
  });

  it("omits provenance when metadata is absent or null, without throwing", () => {
    const { memories } = memoryItems({ memories: [{ memoryId: "m1", content: "x" }, { memoryId: "m2", content: "y", metadata: null }] });
    expect(memories[0].conversationId).toBeUndefined();
    expect(memories[1].conversationId).toBeUndefined();
    expect(memories[0].confidence).toBeUndefined();
  });

  it("reports a skipped pack data need by its real sourceType and status", () => {
    const [item] = contextItems({ userContext: [{ sourceType: "planSummary", status: "SKIPPED" }] });
    expect(item).toEqual({ sourceType: "planSummary", status: "SKIPPED", text: "" });
  });

  it("appends the next page and keeps the first page's total, since the last page reports 0", () => {
    const first = { memories: [{ memoryId: "m1", content: "a" }], totalCount: 2, nextPageToken: "t1" };
    const last = { memories: [{ memoryId: "m2", content: "b" }], totalCount: 0 };
    expect(appendMemoryPage(first, last)).toEqual({ memories: [first.memories[0], last.memories[0]], totalCount: 2 });
  });

  it("carries the next page token forward while more pages remain", () => {
    const first = { memories: [{ memoryId: "m1", content: "a" }], totalCount: 3, nextPageToken: "t1" };
    const middle = { memories: [{ memoryId: "m2", content: "b" }], totalCount: 0, nextPageToken: "t2" };
    expect(appendMemoryPage(first, middle).nextPageToken).toBe("t2");
  });

  it("tolerates an empty or odd memory list", () => {
    expect(memoryItems({})).toEqual({ memories: [], totalCount: 0 });
    expect(memoryItems({ memories: [{ memoryId: "m1", content: "c" }], totalCount: 4 })).toEqual({ memories: [{ memoryId: "m1", content: "c" }], totalCount: 4 });
  });

  it("only accepts ids and categories that are safe in a path or header", () => {
    expect(SAFE_ID.test("001am00000qvjsCAAQ")).toBe(true);
    expect(SAFE_ID.test("../x")).toBe(false);
    expect(SAFE_ID.test("a b")).toBe(false);
    expect(SAFE_CATEGORY.test("Wealth_Risk_Signal")).toBe(true);
    expect(SAFE_CATEGORY.test("a&b=c")).toBe(false);
  });
});

describe("jwt assertion", () => {
  it("is an RS256 JWT the app's certificate can verify", () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwt = jwtAssertion("KEY", "me@org", privateKey.export({ type: "pkcs8", format: "pem" }).toString(), 1_800_000_000_000);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toEqual({ iss: "KEY", sub: "me@org", aud: "https://login.salesforce.com", exp: 1_800_000_180 });
    expect(crypto.verify("RSA-SHA256", Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });
});

describe("customer search SOQL", () => {
  it("lists person accounts only and requires every typed word in the name", () => {
    expect(personAccountSoql("nigel morris")).toBe(
      "SELECT Id, Name FROM Account WHERE IsPersonAccount = true AND Name LIKE '%nigel%' AND Name LIKE '%morris%' ORDER BY Name LIMIT 20",
    );
  });

  it("keeps apostrophes and drops wildcards and backslashes so typed text can't change the query", () => {
    expect(personAccountSoql("O'Brien %_\\")).toBe(
      "SELECT Id, Name FROM Account WHERE IsPersonAccount = true AND Name LIKE '%O\\'Brien%' ORDER BY Name LIMIT 20",
    );
  });

  it("ignores extra spaces and caps the number of words", () => {
    const soql = personAccountSoql("  a   b c d e f g  ", 5);
    expect(soql.match(/Name LIKE/g)).toHaveLength(5);
    expect(soql.endsWith("LIMIT 5")).toBe(true);
  });
});

// Get Context keeps serving deleted facts and preferences (a platform indexing bug); the List API is the truth.
describe("pruneEntry", () => {
  const entry = "SYS_PROFILE_FACT[3]{CREATED,VALUE}\n  2026-12-01T10:00:00.000Z,\"Lives at 780 Mission St., CA\"\n  2026-12-02T10:00:00.000Z,Likes  jazz.\n  2026-12-03T10:00:00.000Z,Gone.\n";

  it("keeps listed rows, matches quoted values and spacing, and recounts the header", () => {
    const out = pruneEntry(entry, new Set(["Lives at 780 Mission St., CA", "Likes jazz."]));
    expect(out).toBe("SYS_PROFILE_FACT[2]{CREATED,VALUE}\n  2026-12-01T10:00:00.000Z,\"Lives at 780 Mission St., CA\"\n  2026-12-02T10:00:00.000Z,Likes  jazz.\n");
  });

  it("returns empty when no row is listed, and leaves other shapes alone", () => {
    expect(pruneEntry("SYS_PROFILE_FACT[1]{CREATED,VALUE}\n  2026-12-03T10:00:00.000Z,Gone.\n", new Set())).toBe("");
    expect(pruneEntry("Free text summary", new Set())).toBe("Free text summary");
  });
});

describe("pruneContextItems", () => {
  const items = [
    { sourceType: "facts", status: "SUCCESS", text: "SYS_PROFILE_FACT[2]{CREATED,VALUE}\n  t1,Kept.\n  t2,Deleted.\n" },
    { sourceType: "preferences", status: "SUCCESS", text: "SYS_PROFILE_PREFERENCES[1]{CREATED,VALUE}\n  t3,Deleted pref.\n" },
    { sourceType: "conversationSummary", status: "SUCCESS", text: "" },
  ];

  it("prunes only the sources it has a list for and drops a source left empty", () => {
    expect(pruneContextItems(items, { facts: new Set(["Kept."]), preferences: new Set() })).toEqual([
      { sourceType: "facts", status: "SUCCESS", text: "SYS_PROFILE_FACT[1]{CREATED,VALUE}\n  t1,Kept.\n" },
      { sourceType: "conversationSummary", status: "SUCCESS", text: "" },
    ]);
    expect(pruneContextItems(items, { facts: new Set(["Kept."]) })[1]).toEqual(items[1]);
  });
});
