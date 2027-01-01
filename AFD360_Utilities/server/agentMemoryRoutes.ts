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
  LISTED_SOURCES,
  pruneContextItems,
  normalizeSpace,
  conversationBody,
  entriesBody,
  memoryItems,
  personAccountSoql,
  sessionBody,
  type MemoryItem,
  type Turn,
} from "../shared/agentMemory.ts";
import type { ContextItem } from "../shared/agentMemory.ts";
import type { WireEntry } from "../shared/types.ts";
import { suggestScenarios } from "./suggest.ts";
import { loadSuggestions, saveSuggestions } from "./suggestionStore.ts";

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
  const items = contextItems(raw);
  return { items: named ? items : pruneContextItems(items, await liveMemories(orgId, owner, items, wire)), raw };
}));

const MAX_LIST_PAGES = 5;

// Current memory text for each listed source (facts, preferences) the context has text for. A source whose list fails is
// left out, so Get Context's lines for it stay as sent.
async function liveMemories(orgId: string, owner: string, items: ContextItem[], wire: WireSink): Promise<Record<string, Set<string>>> {
  const sources = [...new Set(items.filter((i) => LISTED_SOURCES[i.sourceType] && i.text.trim()).map((i) => i.sourceType))];
  const live: Record<string, Set<string>> = {};
  for (const source of sources) {
    const category = LISTED_SOURCES[source];
    try {
      const set = new Set<string>();
      let token: string | undefined;
      for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const list = memoryItems(await beacon(orgId, {
          owner, plane: "read", label: `Context check: ${category}`, method: "GET", path: "/memory",
          query: { profile_id: owner, profile_type: OWNER_TYPE, category, is_unified: "false", page_size: "200", ...(token ? { page_token: token } : {}) },
        }, wire));
        for (const m of list.memories) if (m.content.trim()) set.add(normalizeSpace(m.content));
        token = list.nextPageToken;
        if (!token) break;
      }
      live[source] = set;
    } catch {
      // Unfiltered beats hiding live memories.
    }
  }
  return live;
}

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

const MEMORY_CATEGORY = "Customer_Memory";
const TEMPLATE = "AFD360_Suggest_Scenarios";
const TEMPLATE_TIMEOUT_MS = 120_000;

// The last suggested set for this customer, or null when none was saved (or the file is unreadable).
agentMemoryApi.post("/suggestions", route(async ({ orgId, customerId }) => {
  const owner = id(customerId, "Customer ID");
  return { set: typeof orgId === "string" ? loadSuggestions(orgId, owner) : null };
}));

// Suggest scenarios: reads every memory page and all 9 packs, asks the template, keeps what the evidence backs and
// saves it. Read-only against the org and Agent Memory; every call lands in the Wire. The reads are labelled
// "Suggest read" so All calls doesn't show them as what the agent was told.
agentMemoryApi.post("/suggest", route(async ({ orgId, customerId, customerName }, wire) => {
  const owner = id(customerId, "Customer ID");
  const name = typeof customerName === "string" && customerName.trim() ? customerName.trim().slice(0, 120) : owner;
  const { agent } = agentMemoryConfig(orgId);
  const { myDomain } = getOrgCredentials(orgId);
  const set = await suggestScenarios({ orgId, customerId: owner, customerName: name }, {
    readMemoryPage: async (token) => {
      const raw = await beacon(orgId, {
        owner, plane: "read", label: "Suggest read: memories", method: "GET", path: "/memory",
        query: { profile_id: owner, profile_type: OWNER_TYPE, category: MEMORY_CATEGORY, is_unified: "false", include_metadata: "true", page_size: "50", ...(token ? { page_token: token } : {}) },
      }, wire);
      return memoryItems(raw);
    },
    readPack: async (pack) => {
      const raw = await beacon(orgId, {
        owner, plane: "context", label: `Suggest read: ${pack}`, method: "POST", path: "/context",
        body: contextBody({ conversationId: newConversationId(), ownerId: owner, agentId: agent, pack, params: { account_id: owner } }),
      }, wire);
      return contextItems(raw);
    },
    generate: async (corpus) => {
      const body = await sfJson<{ generations?: { text?: string }[] }>({
        orgId,
        label: "Suggest scenarios (prompt template)",
        method: "POST",
        url: restUrl(myDomain, `/einstein/prompt-templates/${TEMPLATE}/generations`),
        body: { isPreview: false, inputParams: { valueMap: { "Input:Corpus": { value: corpus } } }, additionalConfig: { applicationName: "PromptTemplateGenerationsInvocable" } },
        signal: AbortSignal.timeout(TEMPLATE_TIMEOUT_MS),
        wire,
      });
      const text = body.generations?.[0]?.text;
      if (!text) throw new Error("it returned no text");
      return text;
    },
    now: () => new Date(),
  });
  // A minute of generation shouldn't be lost to a disk error: show the set and say it won't survive a reload.
  try {
    saveSuggestions(set);
  } catch (e) {
    return { set, saveError: `Couldn't save these scenarios (${(e as Error).message}), so they'll be gone after a reload.` };
  }
  return { set };
}));
