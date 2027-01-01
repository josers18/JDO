import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentMemoryApi } from "../server/agentMemoryRoutes.ts";
import { beacon } from "../server/agentMemory.ts";
import { SfError } from "../server/salesforce.ts";

vi.mock("../server/orgStore.ts", () => ({ getOrgCredentials: () => ({ myDomain: "https://demo.my.salesforce.com" }) }));
vi.mock("../server/agentMemory.ts", () => ({
  agentMemoryConfig: () => ({ agent: "Customer_Context_Agent", subject: "s" }),
  beacon: vi.fn(),
  newConversationId: () => "conv-1",
}));

function call(body: Record<string, unknown>) {
  return new Promise<{ status: number; data: any }>((resolve, reject) => {
    let status = 200;
    const res = { status(code: number) { status = code; return this; }, json(data: unknown) { resolve({ status, data }); } };
    agentMemoryApi({ method: "POST", url: "/context", body } as Request, res as Response, reject);
  });
}

// A deleted fact and preference that Get Context still serves, beside one live fact.
const context = {
  userContext: [
    { sourceType: "conversationSummary", status: "SUCCESS" },
    { sourceType: "preferences", status: "SUCCESS", entry: "SYS_PROFILE_PREFERENCES[1]{CREATED,VALUE}\n  2027-01-01T18:50:28.746Z,Maya Patel prefers email.\n" },
    { sourceType: "facts", status: "SUCCESS", entry: "SYS_PROFILE_FACT[2]{CREATED,VALUE}\n  2026-12-01T10:00:00.000Z,Lives in Denver.\n  2027-01-01T18:55:41.709Z,Plans to visit Tokyo.\n" },
  ],
};

describe("Context route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("drops facts and preferences the List API no longer has, reading every page", async () => {
    vi.mocked(beacon).mockImplementation(async (_org, c) => {
      if (c.path === "/context") return context;
      if (c.query?.category === "sys_PROFILE_FACT") {
        return c.query.page_token ? { memories: [{ memoryId: "f2", content: "Lives in Denver." }] } : { memories: [], nextPageToken: "p2" };
      }
      return { memories: [] };
    });
    const { status, data } = await call({ orgId: "org-1", ownerId: "001X" });
    expect(status).toBe(200);
    expect(data.items).toEqual([
      { sourceType: "conversationSummary", status: "SUCCESS", text: "" },
      { sourceType: "facts", status: "SUCCESS", text: "SYS_PROFILE_FACT[1]{CREATED,VALUE}\n  2026-12-01T10:00:00.000Z,Lives in Denver.\n" },
    ]);
    const lists = vi.mocked(beacon).mock.calls.map(([, c]) => c).filter((c) => c.path === "/memory");
    expect(lists.every((c) => c.plane === "read" && c.method === "GET" && c.query?.profile_id === "001X")).toBe(true);
    expect(lists.map((c) => c.query?.category)).toEqual(["sys_PROFILE_PREFERENCES", "sys_PROFILE_FACT", "sys_PROFILE_FACT"]);
  });

  it("keeps a source as sent when its list fails", async () => {
    vi.mocked(beacon).mockImplementation(async (_org, c) => {
      if (c.path === "/context") return context;
      if (c.query?.category === "sys_PROFILE_FACT") throw new SfError("boom", 500, "");
      return { memories: [] };
    });
    const { data } = await call({ orgId: "org-1", ownerId: "001X" });
    expect(data.items.map((i: any) => i.sourceType)).toEqual(["conversationSummary", "facts"]);
    expect(data.items[1].text).toContain("Tokyo");
  });

  it("does not list memories for a named pack", async () => {
    vi.mocked(beacon).mockResolvedValue({ userContext: [{ sourceType: "facts", status: "SUCCESS", entry: "X[1]{A,B}\n  a,b\n" }] });
    await call({ orgId: "org-1", ownerId: "001X", pack: "Service_Case_Context" });
    expect(vi.mocked(beacon).mock.calls.map(([, c]) => c.path)).toEqual(["/context"]);
  });
});
