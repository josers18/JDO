import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { AgentMemoryError, api, memoryApi, streamTurn, type TurnRequest } from "../api";
import type { ConfirmDecision } from "../chat/ApprovalCard";
import { AgentCard, MessageView, Parts } from "../chat/MessageView";
import { CardHead, Chip } from "../chat/CardHead";
import { applyEvent, draftParts, type Draft } from "../chat/draft";
import { rememberCustomer, type Customer } from "./CustomerSearch";
import { GuideBar } from "./GuideBar";
import { MemoryCards } from "./MemoryCards";
import { MemoryTopBar, type MemoryView } from "./MemoryTopBar";
import { MemoryWire } from "./MemoryWire";
import "./messenger.css";
import { appendMemoryPage, type MemoryItem } from "../../../shared/agentMemory";
import { KNOWN_CUSTOMERS, SCENARIOS, agentConversation, firstMessage, newMemoryIds, stripLead, turnSteps, writeBlock } from "../../../shared/memoryDemo";
import { STALL_MS, turnStories } from "../../../shared/memoryStory";
import { guideProgress, type MemorySession } from "../../../shared/memoryTimeline";
import { streamsByTurn } from "../../../shared/turnStats";
import type { Agent, Conversation, Message, OrgsResponse, WireEntry } from "../../../shared/types";

const CUSTOMER_KEY = "afd360.memory.customer";
const VIEW_KEY = "afd360.memory.view";
const TAB_KEY = "afd360.memory.tab";
// Memories take about a minute to extract; look again at these seconds after a turn that wrote a note.
const WATCH_EVERY_MS = 10_000; // extraction takes about a minute; keep asking until the memory shows

export type MemoryTab = "steps" | "calls" | "memory";
export type Arrival = { memoryId: string; at: number };

const CUSTOMER_SCENARIOS = SCENARIOS.filter((s) => s.audience === "customer");

const loadCustomer = (): Customer => {
  try {
    const c = JSON.parse(localStorage.getItem(CUSTOMER_KEY) ?? "null");
    if (typeof c?.id === "string" && typeof c?.name === "string") return c;
  } catch {
    /* fall through to the default */
  }
  return { id: KNOWN_CUSTOMERS[0]!.id, name: KNOWN_CUSTOMERS[0]!.name };
};

const loadChoice = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const v = localStorage.getItem(key);
  return allowed.includes(v as T) ? (v as T) : fallback;
};

const upsert = (list: WireEntry[], entries: WireEntry[]) => {
  const out = [...list];
  for (const e of entries) {
    const i = out.findIndex((w) => w.id === e.id);
    if (i >= 0) out[i] = e;
    else out.push(e);
  }
  return out;
};

export function AgentMemoryModule({ orgs, onOpenAdmin }: { orgs: OrgsResponse; onOpenAdmin: () => void }) {
  const org = orgs.orgs.find((o) => o.id === orgs.activeOrgId) ?? null;
  if (!org) {
    return (
      <div className="memory-look flex h-full flex-col items-center justify-center gap-3 text-ink-3">
        <p>No org configured yet.</p>
        <button onClick={onOpenAdmin} className="rounded-full bg-action px-4 py-2.5 text-sm font-semibold text-action-ink shadow-card">
          Add an org in Admin
        </button>
      </div>
    );
  }
  return <MemoryDemo key={org.id} orgId={org.id} myDomain={org.myDomain ?? ""} onOpenAdmin={onOpenAdmin} />;
}

function MemoryDemo({ orgId, myDomain, onOpenAdmin }: { orgId: string; myDomain: string; onOpenAdmin: () => void }) {
  const [config, setConfig] = useState<{ agent: string; subject: string } | null>(null);
  const [setupError, setSetupError] = useState("");
  const [agent, setAgent] = useState<Agent | null>(null);
  const [agentMissing, setAgentMissing] = useState(false);

  const [customer, setCustomer] = useState<Customer>(loadCustomer);
  // Every conversation with this customer since it was picked, oldest first; the last one is the widget's.
  const [convs, setConvs] = useState<{ conv: Conversation; startedAt: string }[]>([]);
  const [parked, setParked] = useState(false); // New conversation was pressed; the next send starts one
  const [draft, setDraft] = useState<Draft | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [extra, setExtra] = useState<WireEntry[]>([]); // Agent Memory and search calls, placed in sessions by time

  const [category, setCategory] = useState("Customer_Memory");
  const [page, setPage] = useState<{ memories: MemoryItem[]; totalCount: number; nextPageToken?: string } | null>(null);
  const [before, setBefore] = useState<ReadonlySet<string>>(new Set());
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [waiting, setWaiting] = useState(false);

  const [view, setView] = useState<MemoryView>(() => loadChoice(VIEW_KEY, ["live", "timeline"], "live"));
  const [tab, setTab] = useState<MemoryTab>(() => loadChoice(TAB_KEY, ["steps", "calls", "memory"], "steps"));
  const [scenarioId, setScenarioId] = useState(CUSTOMER_SCENARIOS[0]!.id);

  const epoch = useRef(0); // bumped when the customer or category changes, so late replies are dropped
  const timers = useRef<number[]>([]);
  const known = useRef<Set<string>>(new Set()); // Agent Memory conversations that existed before this chat
  const memConv = useRef<string | null>(null); // the Agent Memory conversation the agent wrote to
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const addWire = useCallback((entries: WireEntry[]) => setExtra((w) => upsert(w, entries)), []);
  const updateConv = useCallback(
    (id: string, fn: (c: Conversation) => Conversation) => setConvs((cs) => cs.map((s) => (s.conv.id === id ? { ...s, conv: fn(s.conv) } : s))),
    [],
  );

  // Each session's Wire: its own Agent API calls plus the other calls made from its start until the next one began;
  // calls before the first conversation count in the first.
  const sessions = useMemo<MemorySession[]>(
    () =>
      convs.map((s, i) => {
        const next = convs[i + 1]?.startedAt;
        const mine = extra.filter((w) => (i === 0 || w.startedAt >= s.startedAt) && (next === undefined || w.startedAt < next));
        return { conv: s.conv, startedAt: s.startedAt, wire: upsert(s.conv.wire, mine) };
      }),
    [convs, extra],
  );
  const stories = useMemo(() => sessions.map((s) => turnStories(s.conv.messages, s.wire)), [sessions]);

  const last = sessions.at(-1) ?? null;
  const current = parked ? null : last; // the conversation the widget shows
  const live = last?.conv.status === "live" && !parked;
  const wire = current?.wire ?? extra;

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const choose = <T extends string>(key: string, set: (v: T) => void) => (v: T) => {
    localStorage.setItem(key, v);
    set(v);
  };
  const onTab = choose<MemoryTab>(TAB_KEY, setTab);

  // An Agent Memory call: its wire entries land in the panel even when it fails.
  const memory = useCallback(
    async <T extends { wire: WireEntry[] }>(fn: () => Promise<T>): Promise<T | null> => {
      try {
        const r = await fn();
        addWire(r.wire);
        return r;
      } catch (e) {
        if (e instanceof AgentMemoryError) addWire(e.wire);
        setError((e as Error).message);
        return null;
      }
    },
    [addWire],
  );

  useEffect(() => {
    setConfig(null);
    memoryApi.config(orgId).then(setConfig, (e) => setSetupError(e.message));
  }, [orgId]);
  useEffect(() => {
    if (!config) return;
    api.agents(orgId).then(
      (list) => {
        const a = list.find((x) => x.developerName === config.agent) ?? null;
        setAgent(a);
        setAgentMissing(!a);
      },
      (e) => setError(e.message),
    );
  }, [orgId, config]);

  const readMemories = useCallback(
    async (who: string, cat: string, mine: number) => {
      setLoadingMemories(true);
      const r = await memory(() => memoryApi.memories(orgId, who, cat));
      setLoadingMemories(false);
      if (!r || epoch.current !== mine) return null;
      setPage({ memories: r.memories, totalCount: r.totalCount, nextPageToken: r.nextPageToken });
      return r.memories;
    },
    [memory, orgId],
  );
  const moreMemories = async () => {
    if (!page?.nextPageToken) return;
    const mine = epoch.current;
    setLoadingMemories(true);
    const r = await memory(() => memoryApi.memories(orgId, customer.id, category, page.nextPageToken));
    setLoadingMemories(false);
    if (r && epoch.current === mine) setPage((p) => (p ? appendMemoryPage(p, r) : p));
  };

  // When a read first shows a memory that wasn't there before, so the turn that wrote its note can say how long it took.
  const noteArrivals = (list: MemoryItem[]) => {
    const at = Date.now();
    const ids = newMemoryIds(before, list);
    setArrivals((a) => {
      const seen = new Set(a.map((x) => x.memoryId));
      const add = [...ids].filter((id) => !seen.has(id)).map((memoryId) => ({ memoryId, at }));
      return add.length ? [...a, ...add] : a;
    });
  };
  const refreshMemories = () => {
    readMemories(customer.id, category, epoch.current).then((list) => list && noteArrivals(list));
  };

  // A new customer or category: stop what's running, forget every conversation, and note which memories already exist.
  const reset = useCallback(
    async (who: Customer, cat: string, endSessionOf: Conversation | null) => {
      epoch.current += 1;
      const mine = epoch.current;
      clearTimers();
      abort.current?.abort();
      setConvs([]);
      setParked(false);
      setDraft(null);
      setInput("");
      setError("");
      setWaiting(false);
      setExtra([]);
      setArrivals([]);
      setPage(null);
      memConv.current = null;
      if (endSessionOf?.status === "live") api.endSession(endSessionOf.id).catch(() => {});
      const list = await readMemories(who.id, cat, mine);
      if (list && epoch.current === mine) setBefore(new Set(list.map((m) => m.memoryId)));
    },
    [readMemories],
  );

  useEffect(() => {
    if (config) reset(customer, category, null);
    return () => {
      epoch.current += 1;
      clearTimers();
      abort.current?.abort();
    };
    // Runs once the setup is known; later changes go through pick/category.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const pick = (c: Customer) => {
    rememberCustomer(c);
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(c));
    setCustomer(c);
    reset(c, category, last?.conv ?? null);
  };
  const changeCategory = (cat: string) => {
    setCategory(cat);
    reset(customer, cat, last?.conv ?? null);
  };

  // Ends the live conversation but keeps it, and keeps watching for its memory, so Timeline can show it.
  const newConversation = async () => {
    if (!last || !live || draft) return;
    setParked(true);
    setInput("");
    setError("");
    memConv.current = null;
    const ended = await api.endSession(last.conv.id).catch(() => null);
    updateConv(last.conv.id, (c) => ended ?? { ...c, status: "ended" });
  };

  const fresh = useMemo(() => newMemoryIds(before, page?.memories ?? []), [before, page]);
  const blocked = writeBlock(customer.id);
  const first = customer.name.split(/\s+/)[0] ?? customer.name;
  const scenario = CUSTOMER_SCENARIOS.find((s) => s.id === scenarioId) ?? CUSTOMER_SCENARIOS[0]!;
  const progress = useMemo(() => guideProgress(scenario, stories.map((st) => ({ said: st.map((t) => t.said) }))), [scenario, stories]);

  const messages = (current?.conv.messages ?? []).filter((m) => m.role !== "system");
  const said = useMemo(() => {
    const out: Record<number, string> = {};
    for (const m of current?.conv.messages ?? []) if (m.role === "user") out[m.turn] = stripLead(m.parts.map((p) => (p.kind === "text" ? p.markdown : "")).join(""));
    return out;
  }, [current?.conv.messages]);
  const streams = useMemo(() => streamsByTurn(current?.conv.wire ?? []), [current?.conv.wire]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, draft]);

  // After a turn: read what Agent Memory captured, then the memories; if the agent wrote a note, watch for the new memory.
  const afterTurn = async (c: Conversation, mine: number) => {
    const isStale = () => epoch.current !== mine;
    if (!memConv.current) {
      for (let i = 0; i < 3 && !memConv.current && !isStale(); i++) {
        if (i) await new Promise((r) => setTimeout(r, 3000));
        const r = await memory(() => memoryApi.conversations(orgId, customer.id));
        memConv.current = r ? agentConversation(known.current, r.conversations) : null;
      }
    }
    if (isStale()) return;
    if (memConv.current) await memory(() => memoryApi.conversation(orgId, customer.id, memConv.current!));
    const list = await readMemories(customer.id, category, mine);
    if (list) noteArrivals(list);
    const wrote = streamsByTurn(c.wire).some((w) => w.turn === c.messages.at(-1)?.turn && turnSteps(w).wrote);
    if (isStale() || !list || !wrote) return;
    const seen = newMemoryIds(before, list).size;
    const until = Date.now() + STALL_MS; // after this the step says "Still no memory" and offers Refresh
    // One loop at a time: a newer write restarts it, so it ends at the next new memory.
    clearTimers();
    setWaiting(true);
    const watch = () => {
      timers.current = [
        window.setTimeout(async () => {
          if (epoch.current !== mine) return;
          const now = await readMemories(customer.id, category, mine);
          if (epoch.current !== mine) return;
          if (now) noteArrivals(now);
          if ((now && newMemoryIds(before, now).size > seen) || Date.now() >= until) setWaiting(false);
          else watch();
        }, WATCH_EVERY_MS),
      ];
    };
    watch();
  };

  const send = async () => {
    const text = input.trim();
    if (!text || draft || !agent || blocked) return;
    setError("");
    const mine = epoch.current;
    let id = live ? last!.conv.id : null;
    let text2 = text;
    try {
      if (!id) {
        // The first message names the customer, because the session carries no variables.
        const startedAt = new Date().toISOString();
        known.current = new Set();
        const before0 = await memory(() => memoryApi.conversations(orgId, customer.id));
        known.current = new Set((before0?.conversations ?? []).map((x) => x.id));
        memConv.current = null;
        const c = await api.createConversation({ orgId, agentId: agent.id, agentLabel: agent.label, agentType: agent.agentType, bypassUser: false });
        if (epoch.current !== mine) return;
        setConvs((cs) => [...cs, { conv: c, startedAt }]);
        setParked(false);
        id = c.id;
        text2 = firstMessage(customer.id, text);
      }
      setInput("");
      await runTurn(id, { kind: "text", text: text2 }, mine);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // The customer's answer to the agent's approval card, sent as its own turn.
  const decide: ConfirmDecision = async (decision, toolIds) => {
    if (!live || draft) return;
    setError("");
    await runTurn(last!.conv.id, { kind: "confirm", decision, toolIds }, epoch.current);
  };

  const runTurn = async (id: string, request: TurnRequest, mine: number) => {
    const controller = new AbortController();
    abort.current = controller;
    setDraft({ progress: [], segments: {} });
    try {
      await streamTurn(
        id,
        request,
        (e) => {
          if (e.type === "user-message") updateConv(id, (c) => ({ ...c, messages: [...c.messages, e.message] }));
          else if (e.type === "wire") updateConv(id, (c) => ({ ...c, wire: upsert(c.wire, [e.entry]) }));
          else setDraft((d) => (d ? applyEvent(d, e) : d));
        },
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      abort.current = null;
      const fresh = await api.conversation(id).catch(() => null);
      if (epoch.current === mine) {
        setDraft(null);
        if (fresh) {
          updateConv(id, () => fresh);
          afterTurn(fresh, mine);
        }
      }
    }
  };

  if (setupError) {
    return (
      <div className="memory-look flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="max-w-md text-ink-2">{setupError}</p>
        <button onClick={onOpenAdmin} className="rounded-full bg-action px-4 py-2.5 text-sm font-semibold text-action-ink shadow-card">
          Set up Agent Memory in Admin
        </button>
      </div>
    );
  }

  const busy = Boolean(draft);
  const canSend = Boolean(input.trim()) && !busy && Boolean(agent) && !blocked;
  // Task 9 replaces these with the Behind the scenes panel; until then the tab picks one of the existing bodies.
  const behind = { tab, onTab, sessions, stories, arrivals };

  return (
    <div className="memory-look flex h-full min-w-0 flex-col overflow-hidden px-6 pb-5">
      <MemoryTopBar
        orgId={orgId}
        customer={customer}
        busy={busy}
        onPick={pick}
        append={addWire}
        agentLabel={config ? (agent?.label ?? config.agent) : null}
        live={live}
        view={view}
        onView={choose<MemoryView>(VIEW_KEY, setView)}
        onStatements={() => {}}
        onPrompts={() => {}}
        onNewConversation={newConversation}
      />
      <GuideBar scenarios={CUSTOMER_SCENARIOS} scenario={scenario} onScenario={setScenarioId} progress={progress} first={first} />

      {view === "live" ? (
        <div className="grid min-h-0 flex-1 grid-cols-[360px_minmax(0,1fr)] gap-6 xl:grid-cols-[432px_minmax(0,1fr)]">
          <section aria-label={`What ${first} sees`} className="flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-surface shadow-[var(--shadow-widget)]">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
              {messages.length === 0 && !draft && (
                <div className="grid h-full place-items-center px-6 text-center">
                  <p className="text-sm text-ink-2">Pick a scenario above, or type as {first}.</p>
                </div>
              )}
              {messages.map((m) => (
                <Turn
                  key={m.id}
                  message={m}
                  first={first}
                  streams={streams}
                  agentLabel={agent?.label ?? config?.agent ?? "Agent"}
                  orgId={orgId}
                  myDomain={myDomain}
                  onConfirm={live && !draft ? decide : undefined}
                />
              ))}
              {draft && (
                <AgentCard label={agent?.label ?? "Agent"} streaming>
                  <Parts parts={draftParts(draft)} orgId={orgId} myDomain={myDomain} streaming />
                </AgentCard>
              )}
              <div ref={end} />
            </div>
            <div className="p-3 pt-0">
              {error && <p role="alert" className="mb-2 rounded-lg bg-err/10 px-3 py-2 text-sm text-err">{error}</p>}
              {agentMissing && <p className="mb-2 rounded-lg bg-tint px-3 py-2 text-sm text-ink-2">The agent {config?.agent} isn't in this org's agent list.</p>}
              <div className="flex items-end gap-2 rounded-xl bg-tint p-2">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  rows={2}
                  aria-label={`Message as ${first}`}
                  placeholder={`Say something as ${first}`}
                  className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] text-ink outline-none"
                />
                <button onClick={send} disabled={!canSend} className="flex items-center gap-2 rounded-xl bg-action px-4 py-2.5 text-sm font-semibold text-action-ink disabled:opacity-50">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Send
                </button>
              </div>
              <p className="mt-1.5 px-1 text-xs text-ink-3">
                {blocked
                  ? `Writes are off for ${first}. ${blocked} Pick another customer to send.`
                  : `Sends to ${config?.agent ?? "the agent"}, which may record a note for ${first} in the org.`}
              </p>
            </div>
          </section>

          <section aria-label="Behind the scenes" className="min-h-0 overflow-y-auto rounded-[24px] bg-surface shadow-[var(--shadow-soft)]">
            {behind.tab === "calls" && (
              <MemoryWire wire={wire} conversationId={current?.conv.id ?? null} said={said} extracting={waiting} onWire={addWire} />
            )}
            {behind.tab === "memory" && (
              <MemoryCards
                memories={page?.memories ?? null}
                total={page?.totalCount ?? 0}
                fresh={fresh}
                category={category}
                onCategory={changeCategory}
                loading={loadingMemories}
                waiting={waiting}
                onRefresh={refreshMemories}
                hasMore={Boolean(page?.nextPageToken)}
                onMore={moreMemories}
              />
            )}
          </section>
        </div>
      ) : (
        <section aria-label="Timeline" className="min-h-0 flex-1 rounded-[24px] bg-surface shadow-[var(--shadow-soft)]" />
      )}
    </div>
  );
}

// One message in the thread: the customer's words as sent, or the agent's reply with what it did.
function Turn({
  message: m,
  first,
  streams,
  agentLabel,
  orgId,
  myDomain,
  onConfirm,
}: {
  message: Message;
  first: string;
  streams: WireEntry[];
  agentLabel: string;
  orgId: string;
  myDomain: string;
  onConfirm?: ConfirmDecision;
}) {
  if (m.role === "user") {
    const text = stripLead(m.parts.map((p) => (p.kind === "text" ? p.markdown : "")).join(""));
    return (
      <article className="ml-[8%] rounded-2xl border border-sent-line bg-[color-mix(in_oklab,var(--sent)_45%,var(--surface))] px-[18px] pb-4 pt-3.5 shadow-card">
        <CardHead lane="sent" who={first} time={new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })} />
        <div className="whitespace-pre-wrap break-words text-[15px] font-medium leading-relaxed text-sent-ink">{text}</div>
      </article>
    );
  }
  const stream = streams.find((w) => w.turn === m.turn);
  const steps = stream ? turnSteps(stream) : null;
  return (
    <div className="space-y-1.5">
      <MessageView message={m} agentLabel={agentLabel} orgId={orgId} myDomain={myDomain} onConfirm={onConfirm} />
      {m.role === "agent" && steps && (steps.read || steps.wrote || steps.actions.length > 0) && (
        <div className="mr-[4%] flex flex-wrap gap-1.5 px-1">
          {steps.read && <Chip tone="recv">Read customer context</Chip>}
          {steps.actions.map((a) => <Chip key={a} tone="sent">{a}</Chip>)}
          {steps.wrote && <Chip tone="sent">Saved a note to memory</Chip>}
        </div>
      )}
    </div>
  );
}
