import { crmAccountId, crmQueries } from "../shared/crmGraphql.ts";
import { Router, type Request, type Response } from "express";
import { getOrgCredentials } from "./orgStore.ts";
import { restUrl, sfJson, SfError } from "./salesforce.ts";
import { apiRead, cancel, catalog, recordObject, dataSpaces, queryError, rows, status, submit } from "./query.ts";
import type { WireSink } from "./wire.ts";
import type { QueryApiCall, QueryRunOptions, WireEntry } from "../shared/types.ts";

export const queryApi = Router();

type Handler = (body: Record<string, any>, wire: WireSink) => Promise<Record<string, unknown>>;

const DEFAULT_ROW_LIMIT = 100;
const MAX_ROW_LIMIT = 5000;
const limit = (n: unknown) => Math.max(1, Math.min(MAX_ROW_LIMIT, Number(n) || DEFAULT_ROW_LIMIT));
const space = (s: unknown) => (typeof s === "string" && s !== "default" ? s : "");
const SETTINGS = ["date_style", "lc_time", "query_timeout"];
const API_KINDS: QueryApiCall["kind"][] = ["dataGraph", "insight", "profile", "universalId"];

// Named parameters and query settings, kept to the shapes the Query API takes.
function runOptions(body: Record<string, any>): QueryRunOptions {
  const sqlParameters = (Array.isArray(body.sqlParameters) ? body.sqlParameters : [])
    .filter((p: any) => p && typeof p.name === "string" && p.name)
    .map((p: any) => ({ name: p.name, type: String(p.type || "Varchar"), value: String(p.value ?? "") }));
  const s = body.querySettings && typeof body.querySettings === "object" ? body.querySettings : {};
  const querySettings = Object.fromEntries(SETTINGS.filter((k) => typeof s[k] === "string" && s[k].trim()).map((k) => [k, s[k].trim()]));
  return { sqlParameters, querySettings };
}

// Like the MCP routes, every reply carries the Wire entries for the calls it made, errors included. A SQL error also
// carries its parsed detail: the caret line, SQL state and trace id.
const route = (fn: Handler) => async (req: Request, res: Response) => {
  const wire: WireEntry[] = [];
  // sfJson reports an entry when it starts and again when it completes; keep each once.
  const sink: WireSink = (entry) => void (wire.includes(entry) || wire.push(entry));
  try {
    res.json({ ...(await fn(req.body ?? {}, sink)), wire });
  } catch (e) {
    const sf = e instanceof SfError;
    res.status(sf ? 502 : 400).json({ ...queryError(sf ? e.body : undefined, (e as Error).message), status: sf ? e.status : undefined, wire });
  }
};

queryApi.post("/data-spaces", route(async ({ orgId }, wire) => ({ dataSpaces: await dataSpaces(orgId, wire) })));

queryApi.post(
  "/catalog",
  route(async ({ orgId, dataspace, refresh }, wire) => ({ catalog: await catalog(orgId, space(dataspace), Boolean(refresh), wire) })),
);

queryApi.post("/record-object", route(async ({orgId, dataspace, name, graph}, wire) => {
  if (typeof name !== "string" || !name) throw Error("Choose a graph or profile DMO.");
  return { object: await recordObject(orgId, space(dataspace), name, graph === true, wire) };
}));

queryApi.post(
  "/run",
  route(async (body, wire) => {
    const { orgId, sql, dataspace, rowLimit } = body;
    if (typeof sql !== "string" || !sql.trim()) throw new Error("Write a SQL statement first");
    return { page: await submit(orgId, sql.trim(), space(dataspace), limit(rowLimit), runOptions(body), wire) };
  }),
);

queryApi.post(
  "/read",
  route(async ({ orgId, kind, params, dataspace }, wire) => {
    if (!API_KINDS.includes(kind)) throw new Error(`Unknown read ${kind}`);
    return apiRead(orgId, { kind, params: params && typeof params === "object" ? params : {} }, space(dataspace), wire);
  }),
);

queryApi.post(
  "/status",
  route(async ({ orgId, queryId, dataspace, waitTimeMs }, wire) => ({ status: await status(orgId, String(queryId), space(dataspace), Number(waitTimeMs) || 0, wire) })),
);

queryApi.post(
  "/rows",
  route(async ({ orgId, queryId, dataspace, offset, rowLimit }, wire) => ({
    page: await rows(orgId, String(queryId), space(dataspace), Number(offset) || 0, limit(rowLimit), wire),
  })),
);

queryApi.post(
  "/cancel",
  route(async ({ orgId, queryId, dataspace }, wire) => {
    await cancel(orgId, String(queryId), space(dataspace), wire);
    return { ok: true };
  }),
);

queryApi.post("/note", route(async ({ orgId, documentId }, wire) => {
  if (typeof documentId !== "string" || !/^069[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(documentId)) throw new Error("Invalid content document ID");
  const url = restUrl(getOrgCredentials(orgId).myDomain, `/sobjects/ContentNote/${documentId}/Content`);
  const content = await sfJson({ orgId, method: "GET", label: "Read note", url, wire, responseText: true });
  return { content };
}));

queryApi.post("/crm-graphql", route(async ({ orgId, preset, accountId, after }, wire) => {
  if (preset !== "account" && preset !== "stages") throw Error("Choose a CRM question.");
  if (preset === "account" && !crmAccountId(accountId)) throw Error("Enter a Salesforce Account ID.");
  if (after != null && typeof after !== "string") throw Error("Invalid page cursor.");
  const variables = preset === "account" ? { id: accountId } : { after: after ?? null };
  const result = await sfJson({
    orgId, method: "POST", label: preset === "account" ? "Explore CRM account" : "Opportunities by stage",
    url: restUrl(getOrgCredentials(orgId).myDomain, "/graphql"),
    body: { query: preset === "account" ? crmQueries.account : crmQueries.stages, variables }, wire,
  });
  return { result };
}));
