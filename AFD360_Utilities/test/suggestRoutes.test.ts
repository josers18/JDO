import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentMemoryApi } from "../server/agentMemoryRoutes.ts";
import { beacon } from "../server/agentMemory.ts";
import { SfError, sfJson } from "../server/salesforce.ts";
import { loadSuggestions, saveSuggestions } from "../server/suggestionStore.ts";

vi.mock("../server/orgStore.ts", () => ({ getOrgCredentials: () => ({ myDomain: "https://demo.my.salesforce.com" }) }));
vi.mock("../server/agentMemory.ts", () => ({
  agentMemoryConfig: () => ({ agent: "Customer_Context_Agent", subject: "s" }),
  beacon: vi.fn(),
  newConversationId: () => "conv-1",
}));
vi.mock("../server/salesforce.ts", async (original) => ({ ...(await original<typeof import("../server/salesforce.ts")>()), sfJson: vi.fn() }));
vi.mock("../server/suggestionStore.ts", () => ({ loadSuggestions: vi.fn(), saveSuggestions: vi.fn() }));

function call(path: string, body: Record<string, unknown>) {
  return new Promise<{ status: number; data: any }>((resolve, reject) => {
    let status = 200;
    const res = {
      status(code: number) { status = code; return this; },
      json(data: unknown) { resolve({ status, data }); },
    };
    agentMemoryApi({ method: "POST", url: path, body } as Request, res as Response, reject);
  });
}

const reply = JSON.stringify({
  customerScenarios: [{
    title: "Card for the move", earlier: null, today: "My card was declined again.", packs: ["Service_Case_Context"], lookFor: "Mentions the move.",
    cumulus: "Brief", claude: "Prompt", evidence: [{ memoryId: "m-1", label: "Denver move" }],
  }],
  bankerScenarios: [],
});

const body = { orgId: "org-1", customerId: "001X", customerName: "Ann Lee" };

describe("Suggest scenarios routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(beacon).mockImplementation(async (_org, c) =>
      c.path === "/memory" ? { memories: [{ memoryId: "m-1", content: "Moving to Denver", metadata: { created_date: "2026-12-28T10:00:00Z" } }] } : { contextItems: [] },
    );
    vi.mocked(sfJson).mockResolvedValue({ generations: [{ text: reply }] });
  });

  it("labels its profile reads as Suggest reads, not the agent's context", async () => {
    const r = await call("/suggest", body);
    expect(r.status).toBe(200);
    const labels = vi.mocked(beacon).mock.calls.map(([, c]) => c.label);
    expect(labels).toContain("Suggest read: memories");
    expect(labels).toContain("Suggest read: Client_Goals_Context");
    expect(labels.filter((l) => l.startsWith("Context"))).toEqual([]);
  });

  it("saves the set and returns it", async () => {
    const r = await call("/suggest", body);
    expect(r.data.set.customer).toHaveLength(1);
    expect(r.data.saveError).toBeUndefined();
    expect(saveSuggestions).toHaveBeenCalledOnce();
  });

  // A minute of generation shouldn't vanish because the disk write failed.
  it("still returns the set when saving fails, and says it won't last", async () => {
    vi.mocked(saveSuggestions).mockImplementation(() => { throw new Error("ENOSPC: no space left on device"); });
    const r = await call("/suggest", body);
    expect(r.status).toBe(200);
    expect(r.data.set.customer).toHaveLength(1);
    expect(r.data.saveError).toBe("Couldn't save these scenarios (ENOSPC: no space left on device), so they'll be gone after a reload.");
  });

  it("answers 502 with Salesforce's status when the template is refused", async () => {
    vi.mocked(sfJson).mockRejectedValue(new SfError("NOT_FOUND: no such template", 404, null));
    const r = await call("/suggest", body);
    expect(r.status).toBe(502);
    expect(r.data).toMatchObject({ error: "The template call failed (HTTP 404): NOT_FOUND: no such template", status: 404 });
    expect(saveSuggestions).not.toHaveBeenCalled();
  });

  it("answers 400 when nothing in the profile supports a scenario", async () => {
    vi.mocked(beacon).mockImplementation(async (_org, c) => (c.path === "/memory" ? { memories: [] } : { contextItems: [] }));
    const r = await call("/suggest", body);
    expect(r).toMatchObject({ status: 400, data: { error: "Nothing in the profile supports a scenario." } });
    expect(sfJson).not.toHaveBeenCalled();
  });

  it("rejects a bad customer id before reading anything", async () => {
    const r = await call("/suggest", { ...body, customerId: "../x" });
    expect(r.status).toBe(400);
    expect(beacon).not.toHaveBeenCalled();
  });

  it("returns the saved set, or null without an org", async () => {
    vi.mocked(loadSuggestions).mockReturnValue(null);
    expect((await call("/suggestions", { orgId: "org-1", customerId: "001X" })).data.set).toBeNull();
    expect(loadSuggestions).toHaveBeenCalledWith("org-1", "001X");
    vi.mocked(loadSuggestions).mockClear();
    expect((await call("/suggestions", { customerId: "001X" })).data.set).toBeNull();
    expect(loadSuggestions).not.toHaveBeenCalled();
  });
});
