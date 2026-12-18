import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { AgentMemoryError, memoryApi, type ContextPack } from "../api";
import { WirePanel } from "../chat/WirePanel";
import { CustomerRecordPicker } from "../connect/CustomerRecordPicker";
import type { ContextItem, MemoryItem } from "../../../shared/agentMemory";
import { SAFE_ID } from "../../../shared/agentMemory";
import type { OrgsResponse, WireEntry } from "../../../shared/types";

const inputClass = "w-full min-w-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink";
const actionClass =
  "inline-flex items-center gap-2 rounded-lg bg-action px-3 py-2 text-sm font-semibold text-action-ink disabled:opacity-50";
const quietClass = "rounded-lg border border-line bg-surface px-3 py-1.5 text-sm hover:bg-tint disabled:opacity-50";

type Pending = "send" | "close" | null;

export function AgentMemoryModule({ orgs, onOpenAdmin }: { orgs: OrgsResponse; onOpenAdmin: () => void }) {
  const org = orgs.orgs.find((o) => o.id === orgs.activeOrgId) ?? null;
  const [config, setConfig] = useState<{ agent: string; subject: string } | null>(null);
  const [owner, setOwner] = useState("");
  const [wire, setWire] = useState<WireEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const append = useCallback((entries: WireEntry[]) => setWire((w) => [...w, ...entries]), []);

  const [packs, setPacks] = useState<ContextPack[]>([]);
  const [pack, setPack] = useState("");
  const [accountId, setAccountId] = useState("");
  const [context, setContext] = useState<ContextItem[] | null>(null);

  const [conversationId, setConversationId] = useState("");
  const [customerSays, setCustomerSays] = useState("");
  const [agentSays, setAgentSays] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [conversations, setConversations] = useState<{ id: string; name?: string; status?: string }[] | null>(null);
  const [transcript, setTranscript] = useState<unknown>(null);

  const [category, setCategory] = useState("Wealth_Risk_Signal");
  const [memories, setMemories] = useState<{ memories: MemoryItem[]; totalCount: number; nextPageToken?: string } | null>(null);

  useEffect(() => {
    setConfig(null);
    setError("");
    if (!org) return;
    memoryApi.config(org.id).then((c) => setConfig(c), (e) => setError(e.message));
  }, [org?.id, org?.agentMemoryClientId]);

  // Runs one call: the busy label, the wire entries (also on failure) and the error all land in one place.
  const run = async <T extends { wire: WireEntry[] }>(label: string, fn: () => Promise<T>, done: (r: T) => void) => {
    setBusy(label);
    setError("");
    try {
      const r = await fn();
      append(r.wire);
      done(r);
    } catch (e) {
      if (e instanceof AgentMemoryError) append(e.wire);
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!org) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-ink-3">
        <p>No org configured yet.</p>
        <button onClick={onOpenAdmin} className="rounded-xl bg-action px-4 py-2.5 text-sm font-semibold text-action-ink shadow-card">
          Add an org in Admin
        </button>
      </div>
    );
  }

  const ownerOk = SAFE_ID.test(owner);
  const ready = Boolean(config) && ownerOk && !busy;
  const selected = packs.find((p) => p.contextPackId === pack);
  const paramNames = [...new Set((selected?.dataNeeds ?? []).flatMap((n) => (n.parameters ?? []).map((p) => p.name)))];

  const send = () => {
    setPending(null);
    const turns = [
      ...(customerSays.trim() ? [{ role: "user" as const, text: customerSays }] : []),
      ...(agentSays.trim() ? [{ role: "agent" as const, text: agentSays }] : []),
    ];
    run("Sending", () => memoryApi.send(org.id, owner, turns, conversationId || undefined), (r) => {
      setConversationId(r.conversationId);
      setCustomerSays("");
      setAgentSays("");
    });
  };
  const close = () => {
    setPending(null);
    run("Closing", () => memoryApi.close(org.id, owner, conversationId), () => setConversationId(""));
  };

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
          <div>
            <h1 className="text-xl font-semibold">Agent Memory</h1>
            <p className="mt-1 text-sm text-ink-2">
              Read what an agent is told about a customer, write a conversation for that customer, and see the memories Agent Memory extracts.
              {config && (
                <>
                  {" "}Agent <span className="font-mono">{config.agent}</span>, signed in as <span className="font-mono">{config.subject}</span>.
                </>
              )}
            </p>
          </div>

          {error && <div role="alert" className="rounded-xl border border-err/30 bg-err/10 px-3 py-2 text-sm text-err">{error}</div>}
          {!config && error.includes("isn't set up") && (
            <button onClick={onOpenAdmin} className={actionClass}>
              Set up Agent Memory in Admin
            </button>
          )}

          <Card title="Customer">
            <label className="block text-sm font-medium text-ink-2">
              Individual ID
              <input
                value={owner}
                onChange={(e) => {
                  setOwner(e.target.value.trim());
                  setAccountId((a) => (a === owner ? e.target.value.trim() : a));
                }}
                placeholder="the Individual's ID, which is also its CRM Account ID"
                spellCheck={false}
                className={`${inputClass} mt-1 font-mono`}
              />
            </label>
            <CustomerRecordPicker
              orgId={org.id}
              dataspace=""
              graph={false}
              objectName="ssot__Individual__dlm"
              lookup={false}
              select={(id) => {
                setOwner(id);
                setAccountId(id);
              }}
              append={append}
            />
          </Card>

          <Card title="Context">
            <div className="flex flex-wrap items-end gap-2">
              <button disabled={!ready} onClick={() => run("Loading packs", () => memoryApi.packs(org.id, owner), (r) => setPacks(r.packs))} className={quietClass}>
                Load packs
              </button>
              <button
                disabled={!ready}
                onClick={() => run("Reading context", () => memoryApi.context(org.id, owner, undefined, undefined, conversationId || undefined), (r) => setContext(r.items))}
                className={quietClass}
              >
                Read default context
              </button>
            </div>
            {packs.length > 0 && (
              <div className="mt-3 grid gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto]">
                <select value={pack} onChange={(e) => setPack(e.target.value)} className={inputClass} aria-label="Context pack">
                  <option value="">Choose a pack ({packs.length})</option>
                  {packs.map((p) => (
                    <option key={p.contextPackId} value={p.contextPackId}>
                      {p.contextPackId}
                    </option>
                  ))}
                </select>
                {paramNames.length > 0 ? (
                  <input
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value.trim())}
                    placeholder={`${paramNames.join(", ")} (CRM Account ID)`}
                    aria-label="Pack parameter"
                    className={`${inputClass} font-mono`}
                  />
                ) : (
                  <span />
                )}
                <button
                  disabled={!ready || !pack}
                  onClick={() =>
                    run("Reading pack", () => memoryApi.context(org.id, owner, pack, Object.fromEntries(paramNames.map((n) => [n, accountId])), conversationId || undefined), (r) => setContext(r.items))
                  }
                  className={actionClass}
                >
                  Read pack
                </button>
              </div>
            )}
            {selected?.description && <p className="mt-2 text-xs text-ink-3">{selected.description}</p>}
            {context && (
              <div className="mt-3 space-y-2">
                {context.length === 0 && <p className="text-sm text-ink-3">Nothing came back.</p>}
                {context.map((c, i) => (
                  <div key={i} className="rounded-lg border border-line">
                    <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-xs">
                      <span className="font-mono font-semibold">{c.sourceType}</span>
                      {c.status && <span className="text-ink-3">{c.status}</span>}
                    </div>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs">{c.text || "(empty)"}</pre>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Conversation">
            <p className="text-xs text-ink-3">
              Writes a conversation for this customer into the org. Closing it is what lets Agent Memory extract memories.
              {conversationId && <> Open: <span className="font-mono">{conversationId}</span></>}
            </p>
            <div className="mt-2 grid gap-2 md:grid-cols-2">
              <label className="block text-sm font-medium text-ink-2">
                Customer says
                <textarea value={customerSays} onChange={(e) => setCustomerSays(e.target.value)} rows={4} className={`${inputClass} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-ink-2">
                Agent replies
                <textarea value={agentSays} onChange={(e) => setAgentSays(e.target.value)} rows={4} className={`${inputClass} mt-1`} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button disabled={!ready || (!customerSays.trim() && !agentSays.trim())} onClick={() => setPending("send")} className={actionClass}>
                {conversationId ? "Add to conversation" : "Start conversation"}
              </button>
              <button disabled={!ready || !conversationId} onClick={() => setPending("close")} className={quietClass}>
                Close conversation
              </button>
              {conversationId && (
                <button disabled={Boolean(busy)} onClick={() => setConversationId("")} className={quietClass}>
                  Forget this conversation
                </button>
              )}
            </div>
            {pending && (
              <div role="alertdialog" aria-label="Approve write" className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-tint px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  {pending === "send"
                    ? `Write ${conversationId ? "these messages to the open conversation" : "a new conversation with these messages"} for ${owner} in ${org.name}.`
                    : `Close conversation ${conversationId} in ${org.name} so memories can be extracted.`}
                </span>
                <button onClick={pending === "send" ? send : close} className={actionClass}>
                  Approve
                </button>
                <button onClick={() => setPending(null)} className={quietClass}>
                  Cancel
                </button>
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                disabled={!ready}
                onClick={() => run("Listing conversations", () => memoryApi.conversations(org.id, owner), (r) => setConversations(r.conversations))}
                className={quietClass}
              >
                List conversations
              </button>
            </div>
            {conversations && (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line text-sm">
                {conversations.length === 0 && <li className="px-3 py-2 text-ink-3">No conversations for this customer.</li>}
                {conversations.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="min-w-0 break-all font-mono text-xs">{c.id}</span>
                    <span className="shrink-0 text-xs text-ink-3">{c.status}</span>
                    <button
                      disabled={!ready}
                      onClick={() => run("Reading conversation", () => memoryApi.conversation(org.id, owner, c.id), (r) => setTranscript(r.conversation))}
                      className={quietClass}
                    >
                      Read
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {transcript !== null && (
              <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-console p-3 text-xs text-console-ink">{JSON.stringify(transcript, null, 2)}</pre>
            )}
          </Card>

          <Card title="Memories">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block min-w-0 flex-1 text-sm font-medium text-ink-2">
                Memory category
                <input value={category} onChange={(e) => setCategory(e.target.value)} spellCheck={false} className={`${inputClass} mt-1 font-mono`} />
              </label>
              <button disabled={!ready || !category} onClick={() => run("Reading memories", () => memoryApi.memories(org.id, owner, category), setMemories)} className={actionClass}>
                Read memories
              </button>
            </div>
            <p className="mt-1 text-xs text-ink-3">Only categories the agent is subscribed to can be read; others return Access forbidden.</p>
            {memories && (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-ink-3">{memories.totalCount} in total</p>
                {memories.memories.length === 0 && <p className="text-sm text-ink-3">No memories yet. Extraction runs after a conversation is closed and can take a few minutes.</p>}
                {memories.memories.map((m) => (
                  <div key={m.memoryId} className="rounded-lg border border-line px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    <p className="mt-1 text-xs text-ink-3">
                      {m.conversationId ? `from conversation ${m.conversationId}` : "source not reported"}
                      {" · "}
                      {typeof m.confidence === "number" ? `confidence ${m.confidence.toFixed(2)}` : "confidence not reported"}
                    </p>
                    <p className="mt-1 break-all font-mono text-xs text-ink-3">{m.memoryId}</p>
                  </div>
                ))}
                {memories.nextPageToken && (
                  <button
                    disabled={!ready || !category}
                    onClick={() =>
                      run("Loading more memories", () => memoryApi.memories(org.id, owner, category, memories.nextPageToken), (r) =>
                        setMemories({ memories: [...memories.memories, ...r.memories], totalCount: r.totalCount, nextPageToken: r.nextPageToken }),
                      )
                    }
                    className={actionClass}
                  >
                    Load more
                  </button>
                )}
              </div>
            )}
          </Card>

          {busy && (
            <div role="status" className="fixed bottom-4 left-24 flex items-center gap-2 rounded-xl bg-console px-3 py-2 text-xs text-console-ink shadow-lift">
              <Loader2 size={14} className="animate-spin" /> {busy}…
            </div>
          )}
        </div>
      </section>

      <aside className="hidden w-[24rem] shrink-0 flex-col border-l border-line bg-surface lg:flex xl:w-[30rem]">
        <div className="flex items-start justify-between gap-2 px-4 pb-1 pt-4">
          <div>
            <h2 className="text-[17px] font-semibold leading-tight">Wire</h2>
            <div className="text-xs text-ink-3">Every Agent Memory call this session · tokens masked</div>
          </div>
          <button onClick={() => setWire([])} className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium hover:bg-tint">
            Clear
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <WirePanel wire={wire} highlightTurn={null} title="agent_memory" />
        </div>
      </aside>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <h2 className="mb-2 text-sm font-semibold text-ink-2">{title}</h2>
      {children}
    </section>
  );
}
