import type {
  Agent,
  AppEvent,
  Conversation,
  ConversationSummary,
  HxlCard,
  KernelStatus,
  NotebookRun,
  OrgInput,
  OrgSummary,
  OrgTestResult,
  OrgsResponse,
  QueryApiCall,
  QueryCatalog,
  QueryObject,
  QueryPage,
  QueryReply,
  QueryRunOptions,
  QueryStatus,
  TurnUsageResult,
  WireEntry,
} from "../../shared/types";
import type { ContextItem, MemoryItem, Turn } from "../../shared/agentMemory";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  orgs: () => call<OrgsResponse>("GET", "/orgs"),
  createOrg: (o: OrgInput) => call<OrgSummary>("POST", "/orgs", o),
  updateOrg: (id: string, o: OrgInput) => call<OrgSummary>("PUT", `/orgs/${id}`, o),
  deleteOrg: (id: string) => call("DELETE", `/orgs/${id}`),
  activateOrg: (id: string) => call("POST", `/orgs/${id}/activate`),
  testOrg: (id: string) => call<OrgTestResult>("POST", `/orgs/${id}/test`),
  agents: (orgId: string) => call<Agent[]>("GET", `/orgs/${orgId}/agents`),
  usage: (conversationId: string, traceId: string, turn: number | null) =>
    call<TurnUsageResult>("GET", `/conversations/${conversationId}/usage/${traceId}${turn !== null ? `?turn=${turn}` : ""}`),
  conversations: () => call<ConversationSummary[]>("GET", "/conversations"),
  conversation: (id: string) => call<Conversation>("GET", `/conversations/${id}`),
  createConversation: (body: { orgId: string; agentId: string; agentLabel: string; agentType: string; bypassUser: boolean }) =>
    call<Conversation>("POST", "/conversations", body),
  newSession: (id: string) => call<Conversation>("POST", `/conversations/${id}/session`),
  endSession: (id: string) => call<Conversation>("DELETE", `/conversations/${id}/session`),
  deleteConversation: (id: string) => call("DELETE", `/conversations/${id}`),
  // MCP: every response carries the Wire entries for the calls it made (also on errors).
  mcpConnect: (orgId: string, url: string) => mcpCall<McpConnectResult>("/connect", { orgId, url }),
  hxl: (orgId: string, actionType: string, value: unknown) => mcpCall<{ cards: HxlCard[] }>("/hxl", { orgId, actionType, value }),
  hxlRuntime: (orgId: string) => mcpCall<{ runtime: McpUi & { url: string } }>("/hxl-runtime", { orgId }),
  mcpCall: (orgId: string, url: string, name: string, args: unknown) =>
    mcpCall<McpCallResult>("/call", { orgId, url, name, arguments: args }),
  mcpAppCall: (orgId: string, url: string, name: string, args: unknown) =>
    mcpCall<{ result: any }>("/app-call", { orgId, url, name, arguments: args }),
  mcpRead: (orgId: string, url: string, uri: string) => mcpCall<{ result: any }>("/read", { orgId, url, uri }),
  // Data 360 Query: same contract as MCP, the Wire entries ride along on every reply and error.
  dataSpaces: (orgId: string) => queryCall<{ dataSpaces: string[] }>("/data-spaces", { orgId }),
  readNote: (orgId: string, documentId: string) => queryCall<{ content: string }>("/note", { orgId, documentId }),
  recordObject: (orgId: string, dataspace: string, name: string, graph: boolean) =>
    queryCall<{ object: QueryObject | null }>("/record-object", { orgId, dataspace, name, graph }),
  queryCatalog: (orgId: string, dataspace: string, refresh = false) => queryCall<{ catalog: QueryCatalog }>("/catalog", { orgId, dataspace, refresh }),
  queryRun: (orgId: string, sql: string, dataspace: string, rowLimit: number, options: QueryRunOptions = {}) =>
    queryCall<{ page: QueryPage }>("/run", { orgId, sql, dataspace, rowLimit, ...options }),
  queryRead: (orgId: string, call: QueryApiCall, dataspace: string) => queryCall<{ page: QueryPage; done: boolean }>("/read", { orgId, ...call, dataspace }),
  queryStatus: (orgId: string, queryId: string, dataspace: string, waitTimeMs: number) =>
    queryCall<{ status: QueryStatus }>("/status", { orgId, queryId, dataspace, waitTimeMs }),
  queryRows: (orgId: string, queryId: string, dataspace: string, offset: number, rowLimit: number) =>
    queryCall<{ page: QueryPage }>("/rows", { orgId, queryId, dataspace, offset, rowLimit }),
  queryCancel: (orgId: string, queryId: string, dataspace: string) => queryCall<{ ok: boolean }>("/cancel", { orgId, queryId, dataspace }),
  notebookStatus: (orgId: string) => call<KernelStatus>("POST", "/notebook/status", { orgId }),
  notebookRun: (orgId: string, code: string) => call<NotebookRun>("POST", "/notebook/run", { orgId, code }),
  notebookInterrupt: (orgId: string) => call<{ ok: boolean }>("POST", "/notebook/interrupt", { orgId }),
  notebookRestart: (orgId: string) => call<KernelStatus>("POST", "/notebook/restart", { orgId }),
};

// A failed query: the API's message, and for SQL errors the caret line, SQL state and trace id.
export class QueryCallError extends Error {
  constructor(
    message: string,
    public wire: WireEntry[],
    public detail?: string,
    public sqlState?: string,
    public traceId?: string,
    public status?: number,
  ) {
    super(message);
  }
}

async function queryCall<T>(path: string, body: unknown): Promise<QueryReply<T>> {
  const res = await fetch(`/api/query${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ wire: [] }));
  if (!res.ok) throw new QueryCallError(data.message ?? `HTTP ${res.status}`, data.wire ?? [], data.detail, data.sqlState, data.traceId, data.status);
  return data;
}

export interface McpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: { properties?: Record<string, { type?: string; description?: string }>; required?: string[] };
  uiResourceUri: string | null;
  visibility: string[];
}

export interface McpUi {
  uri: string;
  html: string;
  csp?: Record<string, string[]>;
  permissions?: Record<string, object>;
  prefersBorder?: boolean;
}

export interface McpConnectResult {
  serverInfo: { name?: string; title?: string; version?: string };
  tools: McpTool[];
}

export interface McpCallResult {
  result: any;
  ui: McpUi | null;
}

export class McpCallError extends Error {
  constructor(message: string, public wire: WireEntry[]) {
    super(message);
  }
}

async function mcpCall<T>(path: string, body: unknown): Promise<T & { wire: WireEntry[] }> {
  const res = await fetch(`/api/mcp${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ wire: [] }));
  if (!res.ok) throw new McpCallError(data.error ?? `HTTP ${res.status}`, data.wire ?? []);
  return data;
}

// Agent Memory: same contract as MCP, the Wire entries ride along on every reply and error.
export class AgentMemoryError extends Error {
  constructor(message: string, public wire: WireEntry[]) {
    super(message);
  }
}

async function memoryCall<T>(path: string, body: unknown): Promise<T & { wire: WireEntry[] }> {
  const res = await fetch(`/api/agent-memory${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ wire: [] }));
  if (!res.ok) throw new AgentMemoryError(data.error ?? `HTTP ${res.status}`, data.wire ?? []);
  return data;
}

export interface ContextPack {
  contextPackId: string;
  description?: string;
  status?: string;
  dataNeeds?: { name: string; type?: string; description?: string; parameters?: { name: string; type?: string; description?: string }[] }[];
}

export const memoryApi = {
  config: (orgId: string) => memoryCall<{ agent: string; subject: string }>("/config", { orgId }),
  packs: (orgId: string, ownerId: string) => memoryCall<{ packs: ContextPack[] }>("/packs", { orgId, ownerId }),
  context: (orgId: string, ownerId: string, pack?: string, params?: Record<string, string>, conversationId?: string) =>
    memoryCall<{ items: ContextItem[]; raw: unknown }>("/context", { orgId, ownerId, pack, params, conversationId }),
  send: (orgId: string, ownerId: string, turns: Turn[], conversationId?: string) =>
    memoryCall<{ conversationId: string; created: boolean }>("/send", { orgId, ownerId, turns, conversationId, approved: true }),
  close: (orgId: string, ownerId: string, conversationId: string) =>
    memoryCall<{ conversationId: string }>("/close", { orgId, ownerId, conversationId, approved: true }),
  conversations: (orgId: string, ownerId: string) =>
    memoryCall<{ conversations: { id: string; name?: string; status?: string; startTime?: string }[] }>("/conversations", { orgId, ownerId }),
  conversation: (orgId: string, ownerId: string, conversationId: string) => memoryCall<{ conversation: unknown }>("/conversation", { orgId, ownerId, conversationId }),
  memories: (orgId: string, ownerId: string, category: string, pageToken?: string) =>
    memoryCall<{ memories: MemoryItem[]; totalCount: number; nextPageToken?: string }>("/memories", { orgId, ownerId, category, ...(pageToken ? { pageToken } : {}) }),
};

export type TurnRequest = { kind: "text"; text: string } | { kind: "confirm"; decision: "approve" | "reject"; toolIds?: string[] };

// Runs one turn (a message, or an approve/reject answer) and calls onEvent for each server-sent event until it finishes.
export async function streamTurn(id: string, turn: TurnRequest, onEvent: (e: AppEvent) => void, signal: AbortSignal) {
  const { kind, ...body } = turn;
  const res = await fetch(`/api/conversations/${id}/${kind === "text" ? "messages" : "confirm"}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let i: number;
    while ((i = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      const line = block.split("\n").find((l) => l.startsWith("data:"));
      if (line) onEvent(JSON.parse(line.slice(5)));
    }
  }
}
