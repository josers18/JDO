import { Router, type Request, type Response } from "express";
import { agentMemoryConfig, beacon, newConversationId } from "./agentMemory.ts";
import type { WireSink } from "./wire.ts";
import { SfError, restUrl, sfJson } from "./salesforce.ts";
import { getOrgCredentials } from "./orgStore.ts";
import {
  OWNER_TYPE,
  SAFE_CATEGORY,
  SAFE_ID,
  agentParticipantBody,
  contextBody,
  contextItems,
  conversationBody,
  entriesBody,
  memoryItems,
  personAccountSoql,
  sessionBody,
  type Turn,
} from "../shared/agentMemory.ts";
import type { WireEntry } from "../shared/types.ts";

export const agentMemoryApi = Router();

type Handler = (body: Record<string, any>, wire: WireSink) => Promise<Record<string, unknown>>;

// Same contract as the Query and MCP routes: every reply carries the Wire entries for the calls it made, errors included.
const route = (fn: Handler) => async (req: Request, res: Response) => {
  const wire: WireEntry[] = [];
  const sink: WireSink = (entry) => void (wire.includes(entry) || wire.push(entry));
  try {
    res.json({ ...(await fn(req.body ?? {}, sink)), wire });
  } catch (e) {
    const sf = e instanceof SfError;
    res.status(sf ? 502 : 400).json({ error: (e as Error).message, status: sf ? e.status : undefined, wire });
  }
};

const id = (value: unknown, what: string): string => {
  if (typeof value !== "string" || !SAFE_ID.test(value)) throw new Error(`${what} is missing or has characters Agent Memory doesn't accept.`);
  return value;
};

// Writes change the org's conversation history, so they only run when the browser says the person approved them.
const approved = (body: Record<string, any>) => {
  if (body.approved !== true) throw new Error("This writes to the org. Approve it first.");
};

const turns = (value: unknown): Turn[] => {
  const list = (Array.isArray(value) ? value : []).filter(
    (t): t is Turn => (t?.role === "user" || t?.role === "agent") && typeof t.text === "string" && t.text.trim() !== "",
  );
  if (!list.length) throw new Error("Write at least one message.");
  return list.map((t) => ({ role: t.role, text: t.text.trim() }));
};

// The Memory tab's customer search: person accounts by name. Read-only; the Wire records the SOQL call.
agentMemoryApi.post("/customers", route(async ({ orgId, text }, wire) => {
  if (typeof text !== "string" || !text.trim()) throw new Error("Type a name to search.");
  const { myDomain } = getOrgCredentials(orgId);
  const body = await sfJson<{ records: { Id: string; Name: string }[] }>({
    orgId,
    label: "Search customers (SOQL)",
    method: "GET",
    url: restUrl(myDomain, `/query?q=${encodeURIComponent(personAccountSoql(text.slice(0, 100)))}`),
    wire,
  });
  return { customers: body.records.map((r) => ({ id: r.Id, name: r.Name })) };
}));

agentMemoryApi.post("/config", route(async ({ orgId }) => {
  const { agent, subject } = agentMemoryConfig(orgId);
  return { agent, subject };
}));

agentMemoryApi.post("/packs", route(async ({ orgId, ownerId }, wire) => {
  const owner = id(ownerId, "Customer ID");
  const { agent } = agentMemoryConfig(orgId);
  const raw = await beacon<{ contextPacks?: unknown[] }>(orgId, {
    owner, plane: "context", label: "List context packs", method: "GET", path: "/runtime-context-packs",
    query: { agentApiName: agent, pageSize: "50", page: "1" },
  }, wire);
  return { packs: raw?.contextPacks ?? [] };
}));

agentMemoryApi.post("/context", route(async ({ orgId, ownerId, conversationId, pack, params }, wire) => {
  const owner = id(ownerId, "Customer ID");
  const { agent } = agentMemoryConfig(orgId);
  const named = typeof pack === "string" && pack ? id(pack, "Pack name") : undefined;
  const values = Object.fromEntries(
    Object.entries(params && typeof params === "object" ? params : {}).filter(([k, v]) => k && typeof v === "string" && v).map(([k, v]) => [k, v as string]),
  );
  const raw = await beacon(orgId, {
    owner, plane: "context", label: named ? `Context: ${named}` : "Context", method: "POST", path: "/context",
    body: contextBody({ conversationId: conversationId ? id(conversationId, "Conversation ID") : newConversationId(), ownerId: owner, agentId: agent, pack: named, params: values }),
  }, wire);
  return { items: contextItems(raw), raw };
}));

// Starts a conversation and its session when none is given, then adds the messages. The SDK uses one id for both.
agentMemoryApi.post("/send", route(async (body, wire) => {
  approved(body);
  const owner = id(body.ownerId, "Customer ID");
  const { agent } = agentMemoryConfig(body.orgId);
  const list = turns(body.turns);
  const now = new Date();
  const existing = body.conversationId ? id(body.conversationId, "Conversation ID") : null;
  const conversationId = existing ?? newConversationId();
  const call = <T,>(label: string, path: string, payload: unknown) =>
    beacon<T>(body.orgId, { owner, plane: "ingest", label, method: "POST", path, body: payload }, wire);
  if (!existing) {
    await call("Create conversation", "/conversations", conversationBody({ conversationId, ownerId: owner, name: `AFD360 ${now.toISOString().slice(0, 16)}` }));
    await call("Create session", `/conversations/${conversationId}/sessions`, sessionBody({ sessionId: conversationId, ownerId: owner, now }));
    await call("Add agent participant", `/conversations/${conversationId}/sessions/${conversationId}/participants`, agentParticipantBody({ agentId: agent, now }));
  }
  await call("Add entries", `/conversations/${conversationId}/entries`, entriesBody({ sessionId: conversationId, ownerId: owner, agentId: agent, turns: list, now }));
  return { conversationId, created: !existing };
}));

// Closing is what lets Agent Memory extract memories from the conversation.
agentMemoryApi.post("/close", route(async (body, wire) => {
  approved(body);
  const owner = id(body.ownerId, "Customer ID");
  const conversationId = id(body.conversationId, "Conversation ID");
  const call = (label: string, path: string) =>
    beacon(body.orgId, { owner, plane: "ingest", label, method: "POST", path }, wire);
  await call("Close session", `/conversations/${conversationId}/sessions/${conversationId}/close`);
  await call("Close conversation", `/conversations/${conversationId}/close`);
  return { conversationId };
}));

agentMemoryApi.post("/conversations", route(async ({ orgId, ownerId }, wire) => {
  const owner = id(ownerId, "Customer ID");
  const raw = await beacon<{ conversations?: unknown[] }>(orgId, {
    owner, plane: "read", label: "List conversations", method: "GET", path: "/conversations",
    query: { owner_id: owner, owner_type: OWNER_TYPE },
  }, wire);
  return { conversations: raw?.conversations ?? [] };
}));

agentMemoryApi.post("/conversation", route(async ({ orgId, ownerId, conversationId }, wire) => {
  const owner = id(ownerId, "Customer ID");
  const cid = id(conversationId, "Conversation ID");
  const raw = await beacon(orgId, {
    owner, plane: "read", label: "Read conversation", method: "GET", path: `/conversations/${cid}`,
    query: { owner_id: owner, owner_type: OWNER_TYPE, scope: "all" },
  }, wire);
  return { conversation: raw };
}));

agentMemoryApi.post("/memories", route(async ({ orgId, ownerId, category, pageToken }, wire) => {
  const owner = id(ownerId, "Customer ID");
  if (typeof category !== "string" || !SAFE_CATEGORY.test(category)) throw new Error("Choose a memory category.");
  const raw = await beacon(orgId, {
    owner, plane: "read", label: `Memories: ${category}`, method: "GET", path: "/memory",
    query: { profile_id: owner, profile_type: OWNER_TYPE, category, is_unified: "false", include_metadata: "true", page_size: "50", ...(typeof pageToken === "string" && pageToken ? { page_token: pageToken } : {}) },
  }, wire);
  return memoryItems(raw);
}));
