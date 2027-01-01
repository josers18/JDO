// Pure builders and readers for the Agent Memory runtime API ("Beacon"). The server adds auth and the wire.

export type Turn = { role: "user" | "agent"; text: string };

export interface ContextItem {
  sourceType: string;
  status?: string;
  text: string;
}

export interface MemoryItem {
  memoryId: string;
  content: string;
  metadata?: unknown;
  conversationId?: string;
  confidence?: number;
}

export const OWNER_TYPE = "individual";
// Ids go into URL paths and headers, so keep them to a safe alphabet.
export const SAFE_ID = /^[A-Za-z0-9_.:-]{1,80}$/;
export const SAFE_CATEGORY = /^[A-Za-z0-9_ .-]{1,80}$/;

const FAR_FUTURE = "2099-01-01T00:00:00Z";

export function conversationBody(p: { conversationId: string; ownerId: string; name: string }) {
  return {
    conversationId: p.conversationId,
    conversationOwnerId: p.ownerId,
    ownerType: OWNER_TYPE,
    name: p.name,
    channel: { type: "web", id: "agent-sdk" },
    variable: {
      Name: p.name,
      ConversationState: "ACTIVE",
      ExternalRecordId: `ext-${p.conversationId}`,
      MessageDeliveryShortCodeText: "sdk-default",
      ConversationExpirationDateTime: FAR_FUTURE,
    },
  };
}

export function sessionBody(p: { sessionId: string; ownerId: string; now: Date }) {
  return {
    sessionId: p.sessionId,
    conversationOwnerId: p.ownerId,
    ownerType: OWNER_TYPE,
    participants: [
      { id: p.ownerId, type: "individual", role: "owner", startTime: p.now.toISOString(), endTime: null, orgId: "default", variable: {} },
    ],
  };
}

export function agentParticipantBody(p: { agentId: string; now: Date }) {
  return {
    participants: [
      {
        id: p.agentId,
        type: "agent",
        role: "participant",
        startTime: p.now.toISOString(),
        endTime: null,
        orgId: "default",
        variable: { AiAgentType: "Custom", AiAgentApiName: p.agentId, AiAgentVersionApiName: "v1", AiAgentTemplateApiName: "default" },
      },
    ],
  };
}

// One entry per turn, a second apart so the order survives. A user turn and the agent turn after it share an interaction.
export function entriesBody(p: { sessionId: string; ownerId: string; agentId: string; turns: Turn[]; now: Date }) {
  let interaction = 0;
  return {
    sessionId: p.sessionId,
    conversationOwnerId: p.ownerId,
    entries: p.turns.map((t, i) => {
      if (t.role === "user" || i === 0) interaction++;
      const user = t.role === "user";
      return {
        participantId: user ? p.ownerId : p.agentId,
        type: user ? "user_message" : "agent_response",
        role: user ? "owner" : "participant",
        timestamp: new Date(p.now.getTime() + i * 1000).toISOString(),
        category: "Message",
        interactionId: `${p.sessionId}-i${interaction}`,
        content: t.text,
        contentType: "text",
      };
    }),
  };
}

export function contextBody(p: { conversationId: string; ownerId: string; agentId: string; pack?: string; params?: Record<string, string> }) {
  return {
    conversation_id: p.conversationId,
    owner_id: p.ownerId,
    agent_id: p.agentId,
    owner_type: OWNER_TYPE,
    ...(p.pack ? { context_pack: p.pack, params: p.params ?? {} } : {}),
  };
}

// The default context reports summary/preferences/facts, a pack reports one entry per data need.
export function contextItems(raw: unknown): ContextItem[] {
  const list = (raw as { userContext?: unknown })?.userContext;
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    const { entry, sourceType, status, ...rest } = (item ?? {}) as Record<string, unknown>;
    const body = typeof entry === "string" ? entry : Object.keys(rest).length ? JSON.stringify(rest, null, 2) : "";
    return { sourceType: String(sourceType ?? ""), ...(status !== undefined ? { status: String(status) } : {}), text: body };
  });
}

// Get Context keeps serving facts and preferences after they are deleted (its index re-adds the deleted text), so the
// default context is checked against the List API. Source type -> the category that lists it.
export const LISTED_SOURCES: Record<string, string> = { facts: "sys_PROFILE_FACT", preferences: "sys_PROFILE_PREFERENCES" };

const HEADER = /^\S+\[\d+\]\{.*\}$/;

// Keeps the rows of a "NAME[n]{CREATED,VALUE}" entry whose value is in live (spacing normalized) and recounts the header.
// Returns "" when no row is left, and the entry unchanged when it is not in that shape.
export function pruneEntry(entry: string, live: Set<string>): string {
  const lines = entry.split("\n");
  if (!HEADER.test(lines[0]?.trim() ?? "")) return entry;
  const kept = lines.slice(1).filter((line) => {
    if (!line.trim()) return false;
    let value = line.trim().slice(line.trim().indexOf(",") + 1);
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).replace(/\\(["\\])/g, "$1");
    return live.has(normalizeSpace(value));
  });
  if (!kept.length) return "";
  return `${lines[0].trim().replace(/\[\d+\]/, `[${kept.length}]`)}\n${kept.join("\n")}\n`;
}

export const normalizeSpace = (s: string) => s.replace(/\s+/g, " ").trim();

// Prunes each source that has a live list; a source left with no rows is dropped. Sources without a list stay as sent.
export function pruneContextItems(items: ContextItem[], live: Record<string, Set<string>>): ContextItem[] {
  return items.flatMap((item) => {
    const set = live[item.sourceType];
    if (!set || !item.text.trim()) return [item];
    const text = pruneEntry(item.text, set);
    return text ? [{ ...item, text }] : [];
  });
}

export function memoryItems(raw: unknown): { memories: MemoryItem[]; totalCount: number; nextPageToken?: string } {
  const r = (raw ?? {}) as { memories?: unknown; totalCount?: unknown; nextPageToken?: unknown };
  const memories = (Array.isArray(r.memories) ? r.memories : []).map((m) => {
    const x = (m ?? {}) as Record<string, unknown>;
    const meta = x.metadata && typeof x.metadata === "object" && !Array.isArray(x.metadata) ? (x.metadata as Record<string, unknown>) : undefined;
    const ids = meta?.conversationIds;
    const conversationId = typeof ids === "string" ? ids.split(",")[0].trim() : "";
    const rawConfidence = meta?.confidence_score;
    const confidence = typeof rawConfidence === "string" || typeof rawConfidence === "number" ? Number(rawConfidence) : NaN;
    return {
      memoryId: String(x.memoryId ?? ""),
      content: String(x.content ?? ""),
      ...(x.metadata !== undefined ? { metadata: x.metadata } : {}),
      ...(conversationId ? { conversationId } : {}),
      ...(Number.isFinite(confidence) ? { confidence } : {}),
    };
  });
  return {
    memories,
    totalCount: typeof r.totalCount === "number" ? r.totalCount : memories.length,
    ...(typeof r.nextPageToken === "string" && r.nextPageToken ? { nextPageToken: r.nextPageToken } : {}),
  };
}

export type MemoryPage = ReturnType<typeof memoryItems>;

// Beacon reports totalCount on the first page; later pages report 0, so the first page's count stays.
export function appendMemoryPage(current: MemoryPage, next: MemoryPage): MemoryPage {
  return {
    memories: [...current.memories, ...next.memories],
    totalCount: current.totalCount,
    ...(next.nextPageToken ? { nextPageToken: next.nextPageToken } : {}),
  };
}

// Person accounts are the Memory tab's customers, keyed by their 001 account ID. Each word typed must appear in the
// name. Characters that could change the query (wildcards, backslashes, punctuation) are dropped, not escaped.
export function personAccountSoql(text: string, limit = 20): string {
  const terms = text
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}'.-]/gu, "").replace(/'/g, "\\'"))
    .filter(Boolean)
    .slice(0, 5);
  const where = ["IsPersonAccount = true", ...terms.map((t) => `Name LIKE '%${t}%'`)];
  return `SELECT Id, Name FROM Account WHERE ${where.join(" AND ")} ORDER BY Name LIMIT ${limit}`;
}
