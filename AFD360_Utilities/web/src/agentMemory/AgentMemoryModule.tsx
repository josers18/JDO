import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentMemoryError, api, memoryApi, streamTurn, type TurnRequest } from "../api";
import type { ConfirmDecision } from "../chat/ApprovalCard";
import { applyEvent, draftParts, type Draft } from "../chat/draft";
import { rememberCustomer, type Customer } from "./CustomerSearch";
import { BehindTheScenes } from "./BehindTheScenes";
import { CustomerWidget } from "./CustomerWidget";
import { GuideBar } from "./GuideBar";
import { MemoryCards } from "./MemoryCards";
import { MemoryTopBar, type MemoryView } from "./MemoryTopBar";
import { MemoryWire } from "./MemoryWire";
import { ScenarioList, SuggestButton, type SuggestState } from "./ScenarioList";
import { SidePanel } from "./SidePanel";
import { StepsTab } from "./StepsTab";
import { TimelineView } from "./TimelineView";
import { TopicPanel } from "./TopicPanel";
import "./messenger.css";
import { appendMemoryPage, type MemoryItem } from "../../../shared/agentMemory";
import { GREETING, KNOWN_CUSTOMERS, agentConversation, greetingTurn, isGreeting, newMemoryIds, sessionVariables, startFailure, stripLead, turnSteps } from "../../../shared/memoryDemo";
import { stillExtracting, turnStories } from "../../../shared/memoryStory";
import { guideProgress, type MemorySession } from "../../../shared/memoryTimeline";
import { streamsByTurn } from "../../../shared/turnStats";
import type { Agent, Conversation, OrgsResponse, WireEntry } from "../../../shared/types";

const CUSTOMER_KEY = "afd360.memory.customer";
const VIEW_KEY = "afd360.memory.view";
const PANEL_KEY = "afd360.memory.panel";
// Memories take about a minute to extract; look again at these seconds after a turn that wrote a note.
const WATCH_EVERY_MS = 10_000; // extraction takes about a minute; keep asking until the memory shows

export type MemoryPanel = "calls" | "memory" | "statements" | "prompts";
const PANELS: readonly MemoryPanel[] = ["calls", "memory", "statements", "prompts"];
export type Arrival = { memoryId: string; at: number };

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
  const [starting, setStarting] = useState(false); // a session is being created for the greeting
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
  // The one side bar (All calls, Memory, Statements or Prompts), remembered across reloads.
  const [panel, setPanel] = useState<MemoryPanel | null>(() => {
    const v = localStorage.getItem(PANEL_KEY);
    return PANELS.includes(v as MemoryPanel) ? (v as MemoryPanel) : null;
  });
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  // This customer's suggested scenarios: the saved set, or the click that is making a new one.
  const [suggest, setSuggest] = useState<SuggestState>({ status: "idle" });
  const suggestFor = useRef(customer.id); // a suggestion that comes back after a customer switch is dropped
  // Timeline's "N calls" link: All calls shows that conversation, scrolled to the turn, until the next send.
  const [callsAt, setCallsAt] = useState<{ session: number; turn: number } | null>(null);

  const epoch = useRef(0); // bumped when the customer or category changes, so late replies are dropped
  const timers = useRef<number[]>([]);
  const known = useRef<Set<string>>(new Set()); // Agent Memory conversations that existed before this chat
  const memConv = useRef<string | null>(null); // the Agent Memory conversation the agent wrote to
  const abort = useRef<AbortController | null>(null);
  const startingEpoch = useRef<number | null>(null); // the epoch a start is running for, so a second click waits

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
  // The watch loop's timers read these, so they see turns and arrivals added after the loop started.
  const storiesRef = useRef(stories);
  storiesRef.current = stories;
  const arrivalsRef = useRef<Arrival[]>([]);

  const last = sessions.at(-1) ?? null;
  const current = last; // the conversation the widget shows
  const live = last?.conv.status === "live";
  const wire = current?.wire ?? extra;
  const callsOf = (callsAt && sessions[callsAt.session]) || current;

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const choose = <T extends string>(key: string, set: (v: T) => void) => (v: T) => {
    localStorage.setItem(key, v);
    set(v);
  };
  const onView = choose<MemoryView>(VIEW_KEY, setView);
  const openPanel = useCallback((p: MemoryPanel | null) => {
    if (p) localStorage.setItem(PANEL_KEY, p);
    else localStorage.removeItem(PANEL_KEY);
    setPanel(p);
  }, []);
  const togglePanel = (p: MemoryPanel) => openPanel(panel === p ? null : p);
  const closePanel = useCallback(() => openPanel(null), [openPanel]);
  const openCalls = (session: number, turn: number) => {
    setCallsAt({ session, turn });
    openPanel("calls");
    onView("live");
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

  // The saved set for this customer, if any. Nothing is generated here: only the Suggest scenarios click does that.
  useEffect(() => {
    suggestFor.current = customer.id;
    setScenarioId(null);
    setSuggest({ status: "idle" });
    let live = true;
    memoryApi.suggestions(orgId, customer.id).then(
      (r) => {
        if (!live) return;
        addWire(r.wire);
        const set = r.set;
        if (set) setSuggest((s) => (s.status === "idle" ? { status: "ready", set } : s));
      },
      (e) => {
        if (live && e instanceof AgentMemoryError) addWire(e.wire);
      },
    );
    return () => {
      live = false;
    };
  }, [orgId, customer.id, addWire]);

  const runSuggest = async () => {
    const who = customer;
    setSuggest((s) => ({ status: "loading", set: s.set }));
    try {
      const r = await memoryApi.suggest(orgId, who.id, who.name);
      if (suggestFor.current !== who.id) return;
      addWire(r.wire);
      setScenarioId(null);
      setSuggest({ status: "ready", set: r.set });
    } catch (e) {
      if (suggestFor.current !== who.id) return;
      if (e instanceof AgentMemoryError) addWire(e.wire);
      setSuggest((s) => ({ status: "error", set: s.set, error: (e as Error).message }));
    }
  };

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
    const seen = new Set(arrivalsRef.current.map((x) => x.memoryId));
    const add = [...ids].filter((id) => !seen.has(id)).map((memoryId) => ({ memoryId, at }));
    if (!add.length) return;
    arrivalsRef.current = [...arrivalsRef.current, ...add];
    setArrivals(arrivalsRef.current);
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
      setCallsAt(null);
      startingEpoch.current = null;
      setStarting(false);
      setDraft(null);
      setInput("");
      setError("");
      setWaiting(false);
      setExtra([]);
      arrivalsRef.current = [];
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

  // Opens a session that knows the customer and sends the hidden greeting, so the agent's welcome is the first bubble.
  // claimed: the caller (New conversation) already holds the start for this epoch.
  const start = async (mine: number, claimed = false) => {
    if (!claimed && startingEpoch.current === mine) return;
    startingEpoch.current = mine;
    setStarting(true);
    setError("");
    setCallsAt(null);
    try {
      if (!agent) return;
      const startedAt = new Date().toISOString();
      const before0 = await memory(() => memoryApi.conversations(orgId, customer.id));
      if (epoch.current !== mine) return;
      known.current = new Set((before0?.conversations ?? []).map((x) => x.id));
      memConv.current = null;
      const c = await api.createConversation({
        orgId,
        agentId: agent.id,
        agentLabel: agent.label,
        agentType: agent.agentType,
        bypassUser: false,
        variables: sessionVariables(customer),
      });
      if (epoch.current !== mine) {
        api.endSession(c.id).catch(() => {});
        return;
      }
      const failed = startFailure(c);
      if (failed) {
        setError(failed);
        return;
      }
      setConvs((cs) => [...cs, { conv: c, startedAt }]);
      await runTurn(c.id, { kind: "text", text: GREETING }, mine);
    } catch (e) {
      if (epoch.current === mine) setError((e as Error).message);
    } finally {
      if (startingEpoch.current === mine) {
        startingEpoch.current = null;
        setStarting(false);
      }
    }
  };

  // Ends the live conversation but keeps it, and keeps watching for its memory, so Timeline can show it; then greets
  // in a new one.
  const newConversation = async () => {
    const mine = epoch.current;
    if (!last || !live || draft || startingEpoch.current === mine) return;
    startingEpoch.current = mine;
    setStarting(true);
    setCallsAt(null);
    setInput("");
    setError("");
    memConv.current = null;
    const ended = await api.endSession(last.conv.id).catch(() => null);
    if (epoch.current !== mine) return;
    updateConv(last.conv.id, (c) => ended ?? { ...c, status: "ended" });
    await start(mine, true);
  };

  // Back to a blank start with this customer: every conversation, call and Timeline column goes, then the greeting.
  const startOver = async () => {
    if (draft || starting || !convs.length) return;
    const done = reset(customer, category, last?.conv ?? null);
    const mine = epoch.current;
    // Claim the start now, so the blank chat shows Starting… rather than an enabled Start conversation while memories load.
    startingEpoch.current = mine;
    setStarting(true);
    await done;
    if (epoch.current === mine) return start(mine, true);
    if (startingEpoch.current === mine) {
      startingEpoch.current = null;
      setStarting(false);
    }
  };

  const fresh = useMemo(() => newMemoryIds(before, page?.memories ?? []), [before, page]);
  const first = customer.name.split(/\s+/)[0] ?? customer.name;
  const scenario = suggest.set?.customer.find((s) => s.id === scenarioId) ?? null;
  const progress = useMemo(
    () => (scenario ? guideProgress(scenario, stories.map((st) => ({ said: st.map((t) => t.said) }))) : { earlier: false, today: false }),
    [scenario, stories],
  );

  const thread = current?.conv.messages ?? [];
  const greeted = greetingTurn(thread);
  // The hidden greeting message isn't shown: the agent's welcome is the first bubble.
  const messages = thread.filter((m) => m.role !== "system" && !isGreeting(m));
  const said = useMemo(() => {
    const out: Record<number, string> = {};
    for (const m of callsOf?.conv.messages ?? []) if (m.role === "user") out[m.turn] = stripLead(m.parts.map((p) => (p.kind === "text" ? p.markdown : "")).join(""));
    return out;
  }, [callsOf?.conv.messages]);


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
    // One loop at a time: a newer write restarts it. It ends once every note became a memory or stalled (the step then
    // says "Still no memory" and offers Refresh).
    clearTimers();
    setWaiting(true);
    const watch = () => {
      timers.current = [
        window.setTimeout(async () => {
          if (epoch.current !== mine) return;
          const now = await readMemories(customer.id, category, mine);
          if (epoch.current !== mine) return;
          if (now) noteArrivals(now);
          if (!stillExtracting(storiesRef.current, arrivalsRef.current, Date.now())) setWaiting(false);
          else watch();
        }, WATCH_EVERY_MS),
      ];
    };
    watch();
  };

  const send = async () => {
    const text = input.trim();
    if (!text || draft || !live) return;
    setError("");
    setCallsAt(null);
    setInput("");
    await runTurn(last!.conv.id, { kind: "text", text }, epoch.current);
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
  // A statement or scenario line fills the composer on Live, where the composer is.
  const insert = (text: string) => {
    setInput(text);
    onView("live");
  };
  const panelTitles: Record<MemoryPanel, string> = { calls: "All calls", memory: "Memory", statements: `What ${first} might say`, prompts: "Prompts" };
  const sidePanel = (docked: boolean) =>
    panel && (
      <SidePanel title={panelTitles[panel]} docked={docked} onClose={closePanel} action={panel === "prompts" ? <SuggestButton state={suggest} onSuggest={runSuggest} /> : undefined}>
        {panel === "calls" ? (
          <MemoryWire
            wire={callsOf?.wire ?? wire}
            conversationId={callsOf?.conv.id ?? null}
            said={said}
            extracting={waiting}
            onWire={addWire}
            scrollToTurn={callsAt?.turn}
            greetingTurn={greetingTurn(callsOf?.conv.messages ?? [])}
          />
        ) : panel === "memory" ? (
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
        ) : (
          <div className="flex h-full min-h-0 flex-col px-5 pb-5">
            {panel === "statements" ? <TopicPanel onInsert={insert} /> : <ScenarioList first={first} state={suggest} onSuggest={runSuggest} onInsert={insert} />}
          </div>
        )}
      </SidePanel>
    );
  const canSend = Boolean(input.trim()) && !busy && !starting && live;

  return (
    <div className="memory-look flex h-full min-w-0 flex-col overflow-hidden px-6 pb-5">
      <MemoryTopBar
        orgId={orgId}
        customer={customer}
        busy={busy || starting}
        onPick={pick}
        append={addWire}
        agentLabel={config ? (agent?.label ?? config.agent) : null}
        live={live}
        view={view}
        onView={onView}
        onStatements={() => togglePanel("statements")}
        onPrompts={() => togglePanel("prompts")}
        panel={panel === "statements" || panel === "prompts" ? panel : null}
        onNewConversation={newConversation}
        onStartOver={startOver}
        canStartOver={convs.length > 0 && !busy && !starting}
      />

      {view === "live" ? (
        <div
          className={`grid min-h-0 flex-1 grid-cols-[360px_minmax(0,1fr)] gap-6 xl:grid-cols-[432px_minmax(0,1fr)] ${panel ? "min-[1400px]:grid-cols-[380px_minmax(0,1fr)_minmax(0,1fr)] 2xl:grid-cols-[432px_minmax(0,1fr)_minmax(0,1fr)]" : ""}`}
        >
          <CustomerWidget
            first={first}
            messages={messages}
            draft={draft ? draftParts(draft) : null}
            orgId={orgId}
            myDomain={myDomain}
            onConfirm={live && !draft ? decide : undefined}
            onStart={!live && !draft && agent ? () => start(epoch.current) : undefined}
            starting={starting}
            input={input}
            onInput={setInput}
            onSend={send}
            canSend={canSend}
            busy={busy}
            error={error}
            notice={agentMissing ? `The agent ${config?.agent} isn't in this org's agent list.` : ""}
            footnote={`Sends to ${config?.agent ?? "the agent"}, which may record a note for ${first} in the org.`}
          />

          <BehindTheScenes wire={wire} conversationId={current?.conv.id ?? null} onWire={addWire} panel={panel} onPanel={togglePanel} newMemories={fresh.size} greetingTurn={greeted}>
            <StepsTab sessions={current ? stories : []} wire={wire} arrivals={arrivals} memories={page?.memories ?? []} onRefresh={refreshMemories}
              guide={<GuideBar state={suggest} scenario={scenario} onScenario={setScenarioId} onOpenPrompts={() => openPanel("prompts")} onSuggest={runSuggest} progress={progress} first={first} />}
            />
          </BehindTheScenes>

          {panel && sidePanel(true)}
        </div>
      ) : (
        <>
          <TimelineView sessions={sessions} stories={stories} arrivals={arrivals} first={first} agentLabel={agent?.label ?? config?.agent ?? "Agent"} onCalls={openCalls} />
          {/* Timeline needs the width, so Statements and Prompts slide over it. */}
          {(panel === "statements" || panel === "prompts") && sidePanel(false)}
        </>
      )}
    </div>
  );
}
