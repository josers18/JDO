import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, RefreshCw, X } from "lucide-react";
import type { MemoryItem } from "../../../shared/agentMemory";

const pct = (c?: number) => (typeof c === "number" ? `${Math.round(c * 100)}%` : null);

// The saved memories for the customer, as cards that open in a dialog. New ones (written since the chat began) are marked.
export function MemoryCards({
  memories,
  total,
  fresh,
  category,
  onCategory,
  loading,
  waiting,
  onRefresh,
  hasMore,
  onMore,
}: {
  memories: MemoryItem[] | null;
  total: number;
  fresh: ReadonlySet<string>;
  category: string;
  onCategory: (c: string) => void;
  loading: boolean;
  waiting: boolean;
  onRefresh: () => void;
  hasMore: boolean;
  onMore: () => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState(category);
  useEffect(() => setDraft(category), [category]);

  return (
    <section aria-label="Memories" className="rounded-2xl bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base font-semibold">Memories</h2>
        <span className="text-sm text-ink-3">{memories ? `${total} in ${category}` : ""}</span>
        {waiting && <span className="text-sm text-ink-2">Waiting for extraction, about a minute.</span>}
        <form
          className="ml-auto flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) onCategory(draft.trim());
          }}
        >
          <label className="flex items-center gap-2 text-sm text-ink-2">
            Category
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              className="w-44 rounded-lg bg-tint px-2.5 py-1.5 font-mono text-xs text-ink"
            />
          </label>
          <button type="button" onClick={onRefresh} disabled={loading} title="Read memories again" className="flex items-center gap-1.5 rounded-lg bg-tint px-2.5 py-1.5 text-sm font-medium text-ink-2 hover:text-ink disabled:opacity-50">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </form>
      </div>

      {memories === null ? (
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2.5" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[5.5rem] animate-pulse rounded-xl bg-tint" />
          ))}
        </div>
      ) : memories.length === 0 ? (
        <p className="mt-3 rounded-xl bg-tint px-4 py-5 text-sm text-ink-2">
          Nothing saved in {category} for this customer yet. When the agent records a note, it appears here.
        </p>
      ) : (
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2.5">
          {memories.map((m, i) => (
            <li key={m.memoryId}>
              <button onClick={() => setOpen(i)} className="flex h-full w-full flex-col gap-2 rounded-xl bg-tint px-3.5 py-3 text-left hover:bg-sent">
                <span className="line-clamp-2 text-sm leading-snug text-ink">{m.content}</span>
                <span className="mt-auto flex items-center gap-2 text-xs text-ink-3">
                  {fresh.has(m.memoryId) && <span className="rounded-full bg-sent-chip px-2 py-0.5 font-semibold text-sent-ink">New</span>}
                  {pct(m.confidence) && <span>Confidence {pct(m.confidence)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <button onClick={onMore} disabled={loading} className="mt-3 rounded-lg bg-tint px-3 py-1.5 text-sm font-medium text-ink-2 hover:text-ink disabled:opacity-50">
          Show more
        </button>
      )}
      {open !== null && memories?.[open] && (
        <MemoryDialog memory={memories[open]!} index={open} count={memories.length} category={category} isNew={fresh.has(memories[open]!.memoryId)} onMove={setOpen} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}

function MemoryDialog({
  memory,
  index,
  count,
  category,
  isNew,
  onMove,
  onClose,
}: {
  memory: MemoryItem;
  index: number;
  count: number;
  category: string;
  isNew: boolean;
  onMove: (i: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const copy = async () => {
    await navigator.clipboard.writeText(memory.memoryId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const nav = "flex items-center gap-1.5 rounded-lg bg-tint px-3 py-1.5 text-sm font-medium text-ink-2 hover:text-ink disabled:opacity-40";
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && index < count - 1) onMove(index + 1);
        if (e.key === "ArrowLeft" && index > 0) onMove(index - 1);
      }}
      aria-label="Memory"
      className="m-auto w-[min(40rem,92vw)] rounded-2xl bg-surface p-0 text-ink shadow-lift backdrop:bg-black/40"
    >
      <div className="flex items-center gap-2 px-6 pt-5">
        <h3 className="text-sm font-semibold text-ink-2">{category}</h3>
        {isNew && <span className="rounded-full bg-sent-chip px-2 py-0.5 text-xs font-semibold text-sent-ink">New</span>}
        <button onClick={() => ref.current?.close()} aria-label="Close" className="ml-auto rounded-lg p-1.5 text-ink-3 hover:bg-tint hover:text-ink">
          <X size={16} />
        </button>
      </div>
      <p className="whitespace-pre-wrap break-words px-6 py-4 text-[17px] leading-relaxed">{memory.content}</p>
      <dl className="mx-6 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-xl bg-tint px-4 py-3 text-sm">
        {pct(memory.confidence) && (
          <>
            <dt className="text-ink-3">Confidence</dt>
            <dd>{pct(memory.confidence)}</dd>
          </>
        )}
        {memory.conversationId && (
          <>
            <dt className="text-ink-3">From conversation</dt>
            <dd className="truncate font-mono text-xs" title={memory.conversationId}>{memory.conversationId}</dd>
          </>
        )}
        <dt className="text-ink-3">Memory ID</dt>
        <dd className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-xs" title={memory.memoryId}>{memory.memoryId}</span>
          <button onClick={copy} className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-ink-2 hover:bg-surface">
            <Copy size={11} /> {copied ? "Copied" : "Copy"}
          </button>
        </dd>
      </dl>
      {memory.metadata !== undefined && memory.metadata !== null && (
        <details className="mx-6 mt-3 text-sm">
          <summary className="cursor-pointer text-ink-2">Raw metadata</summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-console p-3 font-mono text-xs text-console-ink">{JSON.stringify(memory.metadata, null, 2)}</pre>
        </details>
      )}
      <div className="flex items-center gap-2 px-6 pb-5 pt-4">
        <button onClick={() => onMove(index - 1)} disabled={index === 0} className={nav}>
          <ArrowLeft size={14} /> Previous
        </button>
        <span className="text-sm text-ink-3">{index + 1} of {count}</span>
        <button onClick={() => onMove(index + 1)} disabled={index >= count - 1} className={nav}>
          Next <ArrowRight size={14} />
        </button>
        <button onClick={() => ref.current?.close()} className="ml-auto rounded-lg bg-tint px-3 py-1.5 text-sm font-medium text-ink hover:bg-sent">
          Close
        </button>
      </div>
    </dialog>
  );
}
