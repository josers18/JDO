import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, PanelRightClose, PanelRightOpen, Plus, Send } from "lucide-react";
import { AgentMemoryError, api, memoryApi, streamTurn, type TurnRequest } from "../api";
import type { ConfirmDecision } from "../chat/ApprovalCard";
import { AgentCard, MessageView, Parts } from "../chat/MessageView";
import { CardHead, Chip } from "../chat/CardHead";
import { applyEvent, draftParts, type Draft } from "../chat/draft";
import { CustomerSearch, rememberCustomer, type Customer } from "./CustomerSearch";
import { MemoryCards } from "./MemoryCards";
import { MemoryWire } from "./MemoryWire";
import { TopicPanel } from "./TopicPanel";
import "./messenger.css";
import { appendMemoryPage, type MemoryItem } from "../../../shared/agentMemory";
import { KNOWN_CUSTOMERS, agentConversation, firstMessage, initials, newMemoryIds, stripLead, turnSteps, writeBlock } from "../../../shared/memoryDemo";
import { streamsByTurn } from "../../../shared/turnStats";
import type { Agent, Conversation, Message, OrgsResponse, WireEntry } from "../../../shared/types";

const CUSTOMER_KEY = "afd360.memory.customer";
// Memories take about a minute to extract; look again at these seconds after a turn that wrote a note.
const WATCH_EVERY_MS = 10_000; // extraction takes about a minute; keep asking until the memory shows

const loadCustomer = (): Customer => {
  try {
    const c = JSON.parse(localStorage.getItem(CUSTOMER_KEY) ?? "null");
    if (typeof c?.id === "string" && typeof c?.name === "string") return c;
  } catch {
    /* fall through to the default */
  }
  return { id: KNOWN_CUSTOMERS[0]!.id, name: KNOWN_CUSTOMERS[0]!.name };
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

function useWide() {
  const q = "(min-width: 1280px)"; // docked Wire needs room beside the thread
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function AgentMemoryModule({ orgs, onOpenAdmin }: { orgs: OrgsResponse; onOpenAdmin: () => void }) {
  const org = orgs.orgs.find((o) => o.id === orgs.activeOrgId) ?? null;
  if (!org) {
    return (
      <div className="memory-look flex h-full flex-col items-center justify-center gap-3 text-ink-3">
        <p>No org configured yet.</p>
        <button onClick={onOpenAdmin} className="rounded-xl bg-action px-4 py-2.5 text-sm font-semibold text-action-ink shadow-card">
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
  const [conv, setConv] = useState<Conversation | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [extra, setExtra] = useState<WireEntry[]>([]);

  const [category, setCategory] = useState("Customer_Memory");
  const [page, setPage] = useState<{ memories: MemoryItem[]; totalCount: number; nextPageToken?: string } | null>(null);
  const [before, setBefore] = useState<ReadonlySet<string>>(new Set());
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [wireOpen, setWireOpen] = useState(false);

  const wide = useWide();
  const epoch = useRef(0); // bumped when the customer or conversation changes, so late replies are dropped
  const timers = useRef<number[]>([]);
  const known = useRef<Set<string>>(new Set()); // Agent Memory conversations that existed before this chat
  const memConv = useRef<string | null>(null); // the Agent Memory conversation the agent wrote to
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const addWire = useCallback((entries: WireEntry[]) => setExtra((w) => upsert(w, entries)), []);
  const mergeConvWire = useCallback((entries: WireEntry[]) => setConv((c) => (c ? { ...c, wire: upsert(c.wire, entries) } : c)), []);
  const wire = useMemo(() => upsert(conv?.wire ?? [], extra), [conv?.wire, extra]);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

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

  // A new customer or a new conversation: stop what's running, forget the thread, and note which memories already exist.
  const reset = useCallback(
    async (who: Customer, cat: string, endSessionOf: Conversation | null) => {
      epoch.current += 1;
      const mine = epoch.current;
      clearTimers();
      abort.current?.abort();
      setConv(null);
      setDraft(null);
      setInput("");
      setError("");
      setWaiting(false);
      setExtra([]);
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
    // Runs once the setup is known; later changes go through pick/category/new conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const pick = (c: Customer) => {
    rememberCustomer(c);
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(c));
    setCustomer(c);
    reset(c, category, conv);
  };
  const changeCategory = (cat: string) => {
    setCategory(cat);
    reset(customer, cat, conv);
  };

  const fresh = useMemo(() => newMemoryIds(before, page?.memories ?? []), [before, page]);
  const blocked = writeBlock(customer.id);
  const first = customer.name.split(/\s+/)[0] ?? customer.name;

  const messages = (conv?.messages ?? []).filter((m) => m.role !== "system");
  const said = useMemo(() => {
    const out: Record<number, string> = {};
    for (const m of conv?.messages ?? []) if (m.role === "user") out[m.turn] = stripLead(m.parts.map((p) => (p.kind === "text" ? p.markdown : "")).join(""));
    return out;
  }, [conv?.messages]);
  const streams = useMemo(() => streamsByTurn(conv?.wire ?? []), [conv?.wire]);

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
    const wrote = streamsByTurn(c.wire).some((w) => w.turn === c.messages.at(-1)?.turn && turnSteps(w).wrote);
    if (isStale() || !list || !wrote) return;
    const seen = newMemoryIds(before, list).size;
    // One loop at a time: a newer write restarts it, so it ends at the next new memory.
    clearTimers();
    setWaiting(true);
    const watch = () => {
      timers.current = [
        window.setTimeout(async () => {
          if (epoch.current !== mine) return;
          const now = await readMemories(customer.id, category, mine);
          if (epoch.current !== mine) return;
          if (now && newMemoryIds(before, now).size > seen) setWaiting(false);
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
    let c = conv;
    let text2 = text;
    try {
      if (!c || c.status !== "live") {
        // The first message names the customer, because the session carries no variables.
        known.current = new Set();
        const before0 = await memory(() => memoryApi.conversations(orgId, customer.id));
        known.current = new Set((before0?.conversations ?? []).map((x) => x.id));
        memConv.current = null;
        c = await api.createConversation({ orgId, agentId: agent.id, agentLabel: agent.label, agentType: agent.agentType, bypassUser: false });
        if (epoch.current !== mine) return;
        setConv(c);
        text2 = firstMessage(customer.id, text);
      }
      setInput("");
      await runTurn(c.id, { kind: "text", text: text2 }, mine);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // The customer's answer to the agent's approval card, sent as its own turn.
  const decide: ConfirmDecision = async (decision, toolIds) => {
    if (!conv || draft) return;
    setError("");
    await runTurn(conv.id, { kind: "confirm", decision, toolIds }, epoch.current);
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
          if (e.type === "user-message") setConv((c) => (c ? { ...c, messages: [...c.messages, e.message] } : c));
          else if (e.type === "wire") mergeConvWire([e.entry]);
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
          setConv(fresh);
          afterTurn(fresh, mine);
        }
      }
    }
  };

  if (setupError) {
    return (
      <div className="memory-look flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="max-w-md text-ink-2">{setupError}</p>
        <button onClick={onOpenAdmin} className="rounded-xl bg-action px-4 py-2.5 text-sm font-semibold text-action-ink shadow-card">
          Set up Agent Memory in Admin
        </button>
      </div>
    );
  }

  const busy = Boolean(draft);
  const canSend = Boolean(input.trim()) && !busy && Boolean(agent) && !blocked;
  const wirePanel = (
    <MemoryWire wire={wire} conversationId={conv?.id ?? null} said={said} extracting={waiting} onWire={addWire} />
  );

  return (
    <div className="memory-look relative flex h-full">
      <section className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4 lg:p-6">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-surface px-4 py-3 shadow-card">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-sent-chip text-sm font-bold text-sent-ink">
            {initials(customer.name)}
          </span>
          <div className="min-w-0">
            <CustomerSearch orgId={orgId} current={customer} disabled={busy} onPick={pick} append={addWire} />
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
              <span className="font-mono">{customer.id}</span>
              {config && <span>Agent {agent?.label ?? config.agent}</span>}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {conv?.status === "live" && <Chip tone="recv">Session live</Chip>}
            <button
              onClick={() => reset(customer, category, conv)}
              disabled={busy || !conv}
              className="flex items-center gap-1.5 rounded-xl bg-tint px-3 py-2 text-sm font-medium text-ink hover:bg-sent disabled:opacity-50"
            >
              <Plus size={15} /> New conversation
            </button>
            {!wide && (
              <button onClick={() => setWireOpen((o) => !o)} aria-expanded={wireOpen} className="flex items-center gap-1.5 rounded-xl bg-tint px-3 py-2 text-sm font-medium text-ink hover:bg-sent">
                {wireOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />} Wire
              </button>
            )}
          </div>
        </header>

        <div className="grid gap-4 rounded-2xl bg-surface p-4 shadow-card xl:h-[34rem] xl:grid-cols-[19rem_minmax(0,1fr)]">
          <div className="flex max-h-72 min-h-0 flex-col xl:max-h-none">
            <TopicPanel customer={first} owner={customer} onInsert={(t) => setInput(t)} />
          </div>
          <div className="flex min-h-[24rem] min-w-0 flex-col rounded-xl bg-ground xl:min-h-0">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
              {messages.length === 0 && !draft && (
                <div className="grid h-full place-items-center px-6 text-center">
                  <div>
                    <p className="font-semibold">No messages yet</p>
                    <p className="mt-1 text-sm text-ink-2">Pick a statement on the left, or type as {first}.</p>
                  </div>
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
                  onConfirm={conv?.status === "live" && !draft ? decide : undefined}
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
              <div className="flex items-end gap-2 rounded-xl bg-surface p-2 shadow-card">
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
          </div>
        </div>

        <MemoryCards
          memories={page?.memories ?? null}
          total={page?.totalCount ?? 0}
          fresh={fresh}
          category={category}
          onCategory={changeCategory}
          loading={loadingMemories}
          waiting={waiting}
          onRefresh={() => {
            const mine = epoch.current;
            readMemories(customer.id, category, mine);
          }}
          hasMore={Boolean(page?.nextPageToken)}
          onMore={moreMemories}
        />
      </section>

      {wide ? (
        <aside className="w-[24rem] shrink-0 bg-surface 2xl:w-[28rem]">{wirePanel}</aside>
      ) : (
        wireOpen && (
          <>
            <button aria-label="Close Wire" onClick={() => setWireOpen(false)} className="absolute inset-0 z-10 bg-black/30" />
            <aside className="absolute inset-y-0 right-0 z-20 w-[min(26rem,92vw)] bg-surface shadow-lift">{wirePanel}</aside>
          </>
        )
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
