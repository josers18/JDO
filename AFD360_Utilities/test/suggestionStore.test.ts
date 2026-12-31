import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadSuggestions, saveSuggestions } from "../server/suggestionStore.ts";
import type { SuggestionSet } from "../shared/suggestedScenarios.ts";

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "afd-suggest-store-"));
const set = (orgId = "org-1", customerId = "001X"): SuggestionSet => ({
  orgId,
  customerId,
  customerName: "Ann Lee",
  createdAt: "2026-12-31T17:42:00.000Z",
  customer: [],
  banker: [],
  gaps: ["Client_Goals_Context had no data"],
  trimmed: false,
});

describe("suggestion store", () => {
  it("saves and loads a set", () => {
    const d = dir();
    saveSuggestions(set(), d);
    expect(loadSuggestions("org-1", "001X", d)).toEqual(set());
  });

  it("returns null when there's no file", () => {
    expect(loadSuggestions("org-1", "001X", dir())).toBeNull();
  });

  it("returns null for a corrupt file", () => {
    const d = dir();
    saveSuggestions(set(), d);
    fs.writeFileSync(path.join(d, "suggestions", "org-1", "001X.json"), "{not json");
    expect(loadSuggestions("org-1", "001X", d)).toBeNull();
  });

  it("rejects wrong shape", () => {
    const d = dir();
    saveSuggestions(set(), d);
    fs.writeFileSync(path.join(d, "suggestions", "org-1", "001X.json"), JSON.stringify({ customer: "x" }));
    expect(loadSuggestions("org-1", "001X", d)).toBeNull();
  });

  // A file from an older build, or edited by hand, must not crash the tab when a card reads a missing field.
  it("rejects a set whose scenarios are the wrong shape", () => {
    const d = dir();
    const scenario = { id: "c1", title: "T", earlier: null, today: "Hi", packs: [], lookFor: "", cumulus: "C", claude: "K", evidence: [{ kind: "memory", id: "m-1", label: "x" }] };
    const banker = { id: "b1", title: "T", cumulus: "C", claude: "K", packs: [], lookFor: "", evidence: [{ kind: "pack", pack: "P", record: "r", label: "x" }] };
    saveSuggestions({ ...set(), customer: [scenario], banker: [banker] } as SuggestionSet, d);
    expect(loadSuggestions("org-1", "001X", d)?.customer).toHaveLength(1);
    const write = (v: unknown) => fs.writeFileSync(path.join(d, "suggestions", "org-1", "001X.json"), JSON.stringify(v));
    for (const bad of [
      { ...set(), customer: [{ ...scenario, evidence: "m-1" }] },
      { ...set(), customer: [{ ...scenario, today: 3 }] },
      { ...set(), customer: [{ ...scenario, earlier: undefined }] },
      { ...set(), customer: [{ ...scenario, evidence: [{ kind: "memory" }] }] },
      { ...set(), banker: [{ ...banker, packs: "P" }] },
      { ...set(), gaps: [1] },
    ]) {
      write(bad);
      expect(loadSuggestions("org-1", "001X", d), JSON.stringify(bad).slice(0, 80)).toBeNull();
    }
  });

  it("keeps the same customer's sets apart per org", () => {
    const d = dir();
    saveSuggestions({ ...set("org-1"), customerName: "A" }, d);
    saveSuggestions({ ...set("org-2"), customerName: "B" }, d);
    expect(loadSuggestions("org-1", "001X", d)?.customerName).toBe("A");
    expect(loadSuggestions("org-2", "001X", d)?.customerName).toBe("B");
  });

  it("replaces the earlier set", () => {
    const d = dir();
    saveSuggestions(set(), d);
    saveSuggestions({ ...set(), trimmed: true }, d);
    expect(loadSuggestions("org-1", "001X", d)?.trimmed).toBe(true);
  });

  it("refuses unsafe ids", () => {
    const d = dir();
    expect(() => saveSuggestions(set("../x"), d)).toThrow();
    expect(loadSuggestions("org-1", "../../etc", d)).toBeNull();
  });
});
