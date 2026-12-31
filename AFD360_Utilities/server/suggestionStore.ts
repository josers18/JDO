import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./env.ts";
import type { SuggestionSet } from "../shared/suggestedScenarios.ts";

// The last suggested set per org and customer: data/suggestions/<orgId>/<customerId>.json. A click on Suggest
// scenarios replaces it; a missing, unreadable or malformed file counts as no set.

// Path segments only: letters, digits, underscore and hyphen, so no id can climb out of the folder.
const SEGMENT = /^[A-Za-z0-9_-]{1,80}$/;

function file(orgId: string, customerId: string, dir: string): string {
  if (!SEGMENT.test(orgId) || !SEGMENT.test(customerId)) throw new Error("Invalid org or customer id");
  return path.join(dir, "suggestions", orgId, `${customerId}.json`);
}

const isSet = (v: unknown): v is SuggestionSet => {
  const s = v as SuggestionSet;
  return (
    !!s &&
    typeof s === "object" &&
    typeof s.orgId === "string" &&
    typeof s.customerId === "string" &&
    typeof s.customerName === "string" &&
    typeof s.createdAt === "string" &&
    Array.isArray(s.customer) &&
    Array.isArray(s.banker) &&
    Array.isArray(s.gaps) &&
    typeof s.trimmed === "boolean"
  );
};

export function saveSuggestions(set: SuggestionSet, dir = DATA_DIR): void {
  const p = file(set.orgId, set.customerId, dir);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(set, null, 2));
  fs.renameSync(tmp, p);
}

export function loadSuggestions(orgId: string, customerId: string, dir = DATA_DIR): SuggestionSet | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file(orgId, customerId, dir), "utf8"));
    return isSet(parsed) && parsed.orgId === orgId && parsed.customerId === customerId ? parsed : null;
  } catch {
    return null;
  }
}
