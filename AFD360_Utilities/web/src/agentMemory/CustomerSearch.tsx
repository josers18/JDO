import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Search, X } from "lucide-react";
import { api, QueryCallError } from "../api";
import { rootSearch } from "../../../shared/sqlAssist";
import { KNOWN_CUSTOMERS, initials, writeBlock } from "../../../shared/memoryDemo";
import type { QueryGraphRoot, WireEntry } from "../../../shared/types";

export interface Customer {
  id: string;
  name: string;
}

const RECENT_KEY = "afd360.memory.recent";
const ID_SHAPED = /^[A-Za-z0-9]{15,18}$/;

export const loadRecent = (): Customer[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((c) => typeof c?.id === "string" && typeof c?.name === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
};
export const rememberCustomer = (c: Customer) =>
  localStorage.setItem(RECENT_KEY, JSON.stringify([c, ...loadRecent().filter((r) => r.id !== c.id)].slice(0, 5)));

// What the row shows on the right: only exceptions, as a tag.
const tagFor = (id: string) => (writeBlock(id) ? (id.endsWith("CAAQ") ? "Do not write" : "Read-only") : null);

type Group = { title: string; people: Customer[]; count?: number };

// The customer in the top bar, and the search that opens under it: by name or Individual ID, with the rehearsal
// customers pinned and the last few picks under Recent.
export function CustomerSearch({
  orgId,
  current,
  disabled,
  onPick,
  append,
}: {
  orgId: string;
  current: Customer;
  disabled?: boolean;
  onPick: (c: Customer) => void;
  append: (entries: WireEntry[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [root, setRoot] = useState<QueryGraphRoot | null>(null);
  const [found, setFound] = useState<Customer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  // The Individual DMO's key and name fields, once, the first time the search opens.
  useEffect(() => {
    if (!open || root) return;
    let live = true;
    api
      .recordObject(orgId, "", "ssot__Individual__dlm", false)
      .then((r) => {
        append(r.wire);
        if (live) r.object?.root ? setRoot(r.object.root) : setError("Customer search isn't available for this org.");
      })
      .catch((e) => {
        if (e instanceof QueryCallError) append(e.wire);
        if (live) setError((e as Error).message);
      });
    return () => {
      live = false;
    };
  }, [open, root, orgId, append]);

  const query = text.trim();
  useEffect(() => {
    if (!open || !root || !query) {
      setFound(null);
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      const q = rootSearch(root, query);
      try {
        const r = await api.queryRun(orgId, q.sql, "", 20, { sqlParameters: q.sqlParameters });
        append(r.wire);
        if (!live) return;
        setError("");
        setFound(
          (r.page.data ?? []).map((row) => ({
            id: String(row[0]),
            name: row.slice(1).filter(Boolean).join(" ").trim() || String(row[0]),
          })),
        );
      } catch (e) {
        if (e instanceof QueryCallError) append(e.wire);
        if (live) setError((e as Error).message);
      } finally {
        if (live) setLoading(false);
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, root, query, orgId, append]);

  const groups = useMemo<Group[]>(() => {
    if (query) return found ? [{ title: "Results", people: found, count: found.length }] : [];
    const pinned = KNOWN_CUSTOMERS.map(({ id, name }) => ({ id, name }));
    const recent = loadRecent().filter((r) => !pinned.some((p) => p.id === r.id));
    return [{ title: "Pinned", people: pinned }, ...(recent.length ? [{ title: "Recent", people: recent }] : [])];
  }, [query, found, open]);

  // An ID that isn't in the search results can still be used as typed.
  const asTyped: Customer | null = query && found?.length === 0 && ID_SHAPED.test(query) ? { id: query, name: query } : null;
  const flat = [...groups.flatMap((g) => g.people), ...(asTyped ? [asTyped] : [])];
  useEffect(() => setActive(0), [query, found]);

  const close = useCallback(() => {
    setOpen(false);
    setText("");
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && close();
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, close]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const choose = (c: Customer) => {
    close();
    if (c.id !== current.id) onPick(c);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length);
    } else if (e.key === "Enter" && flat[active]) {
      e.preventDefault();
      choose(flat[active]);
    }
  };

  let index = -1;
  const row = (c: Customer, hint?: string) => {
    index += 1;
    const i = index;
    const tag = tagFor(c.id);
    const here = c.id === current.id;
    return (
      <li
        key={`${hint ?? ""}${c.id}`}
        id={`${listId}-${i}`}
        role="option"
        aria-selected={here}
        onMouseEnter={() => setActive(i)}
        onClick={() => choose(c)}
        className={`grid cursor-pointer grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2.5 py-2 ${i === active ? "bg-tint" : ""}`}
      >
        <span aria-hidden className="grid size-9 place-items-center rounded-[10px] bg-sent-chip text-xs font-bold text-sent-ink">
          {initials(c.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{hint ? <Highlight text={c.name} match={hint} /> : c.name}</span>
          <span className="block truncate font-mono text-xs text-ink-3">{c.id}</span>
        </span>
        {tag ? (
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tag === "Do not write" ? "bg-err/10 text-err" : "bg-tint text-ink-2"}`}>{tag}</span>
        ) : here ? (
          <Check size={15} className="text-ok" aria-label="Current customer" />
        ) : (
          <span />
        )}
      </li>
    );
  };

  return (
    <div ref={wrap} className="relative min-w-0">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex max-w-full items-center gap-1.5 rounded-lg text-left disabled:opacity-60"
      >
        <span className="truncate text-lg font-semibold tracking-tight">{current.name}</span>
        <ChevronDown size={16} className={`shrink-0 text-ink-3 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-2 w-[min(27.5rem,90vw)] rounded-2xl bg-surface p-2 shadow-lift">
          <label className="flex items-center gap-2 rounded-xl bg-tint px-3 focus-within:ring-2 focus-within:ring-action/60">
            {loading ? <Loader2 size={15} className="shrink-0 animate-spin text-ink-3" /> : <Search size={15} className="shrink-0 text-ink-3" />}
            <input
              ref={input}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={flat.length ? `${listId}-${active}` : undefined}
              aria-label="Search customers"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              placeholder="Search by name or Individual ID"
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-ink outline-none"
            />
            {text && (
              <button type="button" aria-label="Clear search" onClick={() => setText("")} className="rounded-md p-1 text-ink-3 hover:text-ink">
                <X size={14} />
              </button>
            )}
          </label>
          <div className="mt-1 max-h-[22rem] overflow-y-auto">
            {error && <p role="alert" className="px-3 py-2 text-sm text-err">{error}</p>}
            <ul id={listId} role="listbox" aria-label="Customers">
              {groups.map((g) => (
                <li key={g.title} role="presentation">
                  <div className="flex items-baseline justify-between px-3 pb-1 pt-2.5 text-xs font-semibold text-ink-3">
                    <span>{g.title}</span>
                    {g.count !== undefined && <span className="font-normal">{g.count >= 20 ? "First 20, type more to narrow" : `${g.count} ${g.count === 1 ? "customer" : "customers"}`}</span>}
                  </div>
                  <ul role="presentation">{g.people.map((c) => row(c, query || undefined))}</ul>
                </li>
              ))}
              {asTyped && (
                <li role="presentation">
                  <ul role="presentation">{row(asTyped)}</ul>
                </li>
              )}
            </ul>
            {query && !loading && found?.length === 0 && !asTyped && !error && (
              <div className="px-3 py-3">
                <p className="text-sm font-semibold">No customers match "{query}"</p>
                <p className="mt-0.5 text-sm text-ink-3">Try a first or last name, or paste a full Individual ID.</p>
              </div>
            )}
          </div>
          <p className="px-3 pb-1 pt-2 text-xs text-ink-3">Choosing another customer starts a new conversation.</p>
        </div>
      )}
    </div>
  );
}

// The part of a name the search matched, underlined.
function Highlight({ text, match }: { text: string; match: string }) {
  const at = text.toLowerCase().indexOf(match.toLowerCase());
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className="underline decoration-action decoration-2 underline-offset-2">{text.slice(at, at + match.length)}</span>
      {text.slice(at + match.length)}
    </>
  );
}
