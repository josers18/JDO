import crypto from "node:crypto";
import { getOrgCredentials } from "./orgStore.ts";
import { sfJson, SfError } from "./salesforce.ts";
import type { WireSink } from "./wire.ts";

// Agent Memory has two planes. This file is the runtime one ("Beacon"): a Salesforce JWT-bearer login, then the a360
// token exchange for one customer (xid) and agent (aid), then calls to the Beacon host the exchange returns.
// Reads work with any Data Cloud scope; writes need cdp_ingest_api, which is why the app is a JWT-bearer app of its own.

const A360_GRANT = "urn:salesforce:grant-type:external:cdp";
const SKEW_MS = 5 * 60_000;

interface Beacon {
  token: string;
  base: string;
  expiresAt: number;
}

const coreTokens = new Map<string, { token: string; expiresAt: number }>(); // orgId -> core access token
const beacons = new Map<string, Beacon>(); // orgId|agent|owner -> a360 token

export type Plane = "ingest" | "context" | "read";

// Beacon names the data space and agent in different headers per endpoint family.
function planeHeaders(plane: Plane, agent: string, owner: string): Record<string, string> {
  if (plane === "ingest") return { dataspace: "default", owner_id: owner, agent_id: agent };
  if (plane === "context") return { "ctx-dataspace-ds_name": "default", agent_id: agent };
  return { "x-sfdc-dataspace": "default", agent_id: agent };
}

const b64 = (v: Buffer | string) => Buffer.from(v).toString("base64url");

export function jwtAssertion(clientId: string, subject: string, privateKey: string, now = Date.now()): string {
  const head = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64(JSON.stringify({ iss: clientId, sub: subject, aud: "https://login.salesforce.com", exp: Math.floor(now / 1000) + 180 }));
  const signature = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${claims}`), privateKey);
  return `${head}.${claims}.${b64(signature)}`;
}

export function agentMemoryConfig(orgId: string) {
  const org = getOrgCredentials(orgId);
  if (!org.agentMemoryClientId || !org.agentMemorySubject || !org.agentMemoryAgent || !org.agentMemoryPrivateKey) {
    throw new Error("Agent Memory isn't set up for this org. Add its JWT-bearer app under Admin → Orgs.");
  }
  return { myDomain: org.myDomain, clientId: org.agentMemoryClientId, subject: org.agentMemorySubject, agent: org.agentMemoryAgent, privateKey: org.agentMemoryPrivateKey };
}

async function coreToken(orgId: string, wire: WireSink, force: boolean): Promise<string> {
  const cached = coreTokens.get(orgId);
  if (cached && !force && cached.expiresAt > Date.now()) return cached.token;
  const cfg = agentMemoryConfig(orgId);
  const res = await sfJson<{ access_token: string }>({
    orgId,
    label: "Agent Memory: JWT bearer login",
    method: "POST",
    url: `${cfg.myDomain}/services/oauth2/token`,
    form: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwtAssertion(cfg.clientId, cfg.subject, cfg.privateKey) },
    auth: false,
    wire,
  });
  coreTokens.set(orgId, { token: res.access_token, expiresAt: Date.now() + 30 * 60_000 });
  return res.access_token;
}

async function beaconSession(orgId: string, owner: string, wire: WireSink, force: boolean): Promise<Beacon> {
  const { myDomain, agent } = agentMemoryConfig(orgId);
  const key = `${orgId}|${agent}|${owner}`;
  const cached = beacons.get(key);
  if (cached && !force && cached.expiresAt > Date.now()) return cached;
  const res = await sfJson<{ access_token: string; instance_url: string; expires_in?: number }>({
    orgId,
    label: "Agent Memory: a360 token exchange",
    method: "POST",
    url: `${myDomain}/services/a360/token`,
    form: {
      grant_type: A360_GRANT,
      subject_token: await coreToken(orgId, wire, force),
      subject_token_type: "urn:ietf:params:oauth:token-type:access_token",
      aid: agent, // the agent's API name; its record id is rejected
      xid: owner,
    },
    auth: false,
    wire,
  });
  const base = /^https?:\/\//.test(res.instance_url) ? res.instance_url : `https://${res.instance_url}`;
  const session = { token: res.access_token, base: base.replace(/\/+$/, ""), expiresAt: Date.now() + (res.expires_in ?? 3600) * 1000 - SKEW_MS };
  beacons.set(key, session);
  return session;
}

export interface BeaconCall {
  owner: string;
  plane: Plane;
  label: string;
  method: "GET" | "POST";
  path: string; // under /api/v1/agentic
  query?: Record<string, string>;
  body?: unknown;
}

// One Beacon request. A 401 means the cached tokens went stale: log in again once.
export async function beacon<T = unknown>(orgId: string, call: BeaconCall, wire: WireSink): Promise<T> {
  const { agent } = agentMemoryConfig(orgId);
  for (let attempt = 0; ; attempt++) {
    const session = await beaconSession(orgId, call.owner, wire, attempt > 0);
    const qs = call.query ? `?${new URLSearchParams(call.query)}` : "";
    try {
      return await sfJson<T>({
        orgId,
        label: `Agent Memory: ${call.label}`,
        method: call.method,
        url: `${session.base}/api/v1/agentic${call.path}${qs}`,
        headers: { Authorization: `Bearer ${session.token}`, ...planeHeaders(call.plane, agent, call.owner) },
        body: call.body,
        auth: false,
        wire,
      });
    } catch (e) {
      if (!(e instanceof SfError) || e.status !== 401 || attempt > 0) throw e;
    }
  }
}

const rand = () => crypto.randomBytes(5).toString("hex");
export const newConversationId = () => `afd-${rand()}`;
