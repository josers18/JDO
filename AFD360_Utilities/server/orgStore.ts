import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR, MASTER_KEY } from "./env.ts";
import { decrypt, encrypt } from "./crypto.ts";
import type { OrgInput, OrgSummary, OrgsResponse } from "../shared/types.ts";

interface StoredOrg extends Omit<OrgSummary, "secretLast4" | "dataCloudSecretLast4" | "agentMemoryKeySaved"> {
  secretEnc: string;
  dataCloudSecretEnc?: string;
  agentMemoryKeyEnc?: string;
}

interface OrgFile {
  orgs: StoredOrg[];
  activeOrgId: string | null;
}

const FILE = path.join(DATA_DIR, "orgs.json");

function read(): OrgFile {
  if (!fs.existsSync(FILE)) return { orgs: [], activeOrgId: null };
  return JSON.parse(fs.readFileSync(FILE, "utf8"));
}

function write(data: OrgFile) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}

function summarize(o: StoredOrg): OrgSummary {
  const { secretEnc, dataCloudSecretEnc, agentMemoryKeyEnc, ...rest } = o;
  return {
    ...rest,
    ...(agentMemoryKeyEnc ? { agentMemoryKeySaved: true } : {}),
    secretLast4: decrypt(secretEnc, MASTER_KEY).slice(-4),
    ...(dataCloudSecretEnc ? { dataCloudSecretLast4: decrypt(dataCloudSecretEnc, MASTER_KEY).slice(-4) } : {}),
  };
}

function normalizeDomain(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  return trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
}

export function listOrgs(): OrgsResponse {
  const data = read();
  return { orgs: data.orgs.map(summarize), activeOrgId: data.activeOrgId };
}

export function getOrgCredentials(id: string) {
  const org = read().orgs.find((o) => o.id === id);
  if (!org) throw new Error(`Unknown org ${id}`);
  return {
    ...org,
    clientSecret: decrypt(org.secretEnc, MASTER_KEY),
    dataCloudClientSecret: org.dataCloudSecretEnc ? decrypt(org.dataCloudSecretEnc, MASTER_KEY) : undefined,
    agentMemoryPrivateKey: org.agentMemoryKeyEnc ? decrypt(org.agentMemoryKeyEnc, MASTER_KEY) : undefined,
  };
}

export function createOrg(input: OrgInput): OrgSummary {
  if (!input.name || !input.myDomain || !input.clientId || !input.clientSecret) {
    throw new Error("name, myDomain, clientId and clientSecret are required");
  }
  const data = read();
  const org: StoredOrg = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    myDomain: normalizeDomain(input.myDomain),
    clientId: input.clientId.trim(),
    secretEnc: encrypt(input.clientSecret.trim(), MASTER_KEY),
    createdAt: new Date().toISOString(),
  };
  setDataCloudApp(org, input);
  setAgentMemoryApp(org, input);
  data.orgs.push(org);
  data.activeOrgId ??= org.id;
  write(data);
  return summarize(org);
}

export function updateOrg(id: string, input: OrgInput): OrgSummary {
  const data = read();
  const org = data.orgs.find((o) => o.id === id);
  if (!org) throw new Error(`Unknown org ${id}`);
  org.name = input.name.trim();
  org.myDomain = normalizeDomain(input.myDomain);
  org.clientId = input.clientId.trim();
  if (input.clientSecret) org.secretEnc = encrypt(input.clientSecret.trim(), MASTER_KEY);
  setDataCloudApp(org, input);
  setAgentMemoryApp(org, input);
  write(data);
  return summarize(org);
}

// The Data Cloud app is optional; clearing its key removes it, and a blank secret keeps the saved one.
function setDataCloudApp(org: StoredOrg, input: OrgInput) {
  const clientId = input.dataCloudClientId?.trim();
  if (!clientId) {
    delete org.dataCloudClientId;
    delete org.dataCloudSecretEnc;
    return;
  }
  const secret = input.dataCloudClientSecret?.trim();
  if (!secret && !org.dataCloudSecretEnc) throw new Error("The Data Cloud app needs its consumer secret");
  org.dataCloudClientId = clientId;
  if (secret) org.dataCloudSecretEnc = encrypt(secret, MASTER_KEY);
}

// The Agent Memory app is optional; clearing its key removes it, and a blank private key keeps the saved one.
function setAgentMemoryApp(org: StoredOrg, input: OrgInput) {
  const clientId = input.agentMemoryClientId?.trim();
  if (!clientId) {
    delete org.agentMemoryClientId;
    delete org.agentMemorySubject;
    delete org.agentMemoryAgent;
    delete org.agentMemoryKeyEnc;
    return;
  }
  const subject = input.agentMemorySubject?.trim();
  const agent = input.agentMemoryAgent?.trim();
  const key = input.agentMemoryPrivateKey?.trim();
  if (!subject || !agent) throw new Error("The Agent Memory app needs a username and the agent's API name");
  if (!key && !org.agentMemoryKeyEnc) throw new Error("The Agent Memory app needs its private key");
  if (key && !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(key)) throw new Error("The private key must be a PEM (-----BEGIN PRIVATE KEY-----)");
  org.agentMemoryClientId = clientId;
  org.agentMemorySubject = subject;
  org.agentMemoryAgent = agent;
  if (key) org.agentMemoryKeyEnc = encrypt(key, MASTER_KEY);
}

export function deleteOrg(id: string) {
  const data = read();
  data.orgs = data.orgs.filter((o) => o.id !== id);
  if (data.activeOrgId === id) data.activeOrgId = data.orgs[0]?.id ?? null;
  write(data);
}

export function setActiveOrg(id: string) {
  const data = read();
  if (!data.orgs.some((o) => o.id === id)) throw new Error(`Unknown org ${id}`);
  data.activeOrgId = id;
  write(data);
}
