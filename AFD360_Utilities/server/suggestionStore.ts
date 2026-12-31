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

// Every field the cards read, all the way down, so a file from an older build can't crash the tab.
type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const strings = (o: Rec, keys: string[]) => keys.every((k) => typeof o[k] === "string");
const stringList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
const isRef = (v: unknown) =>
  isObj(v) && typeof v.label === "string" && ((v.kind === "memory" && typeof v.id === "string") || (v.kind === "pack" && strings(v, ["pack", "record"])));
const isScenario = (v: unknown, keys: string[]) =>
  isObj(v) && strings(v, ["id", "title", "cumulus", "claude", "lookFor", ...keys]) && stringList(v.packs) && Array.isArray(v.evidence) && v.evidence.every(isRef);
const isCustomer = (v: unknown) => isScenario(v, ["today"]) && isObj(v) && (v.earlier === null || typeof v.earlier === "string");

const isSet = (v: unknown): v is SuggestionSet =>
  isObj(v) &&
  strings(v, ["orgId", "customerId", "customerName", "createdAt"]) &&
  Array.isArray(v.customer) &&
  v.customer.every(isCustomer) &&
  Array.isArray(v.banker) &&
  v.banker.every((b) => isScenario(b, [])) &&
  stringList(v.gaps) &&
  typeof v.trimmed === "boolean";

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
