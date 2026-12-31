import { MessagesSquare, RotateCcw, ScrollText, SquarePen } from "lucide-react";
import { CustomerSearch, type Customer } from "./CustomerSearch";
import { initials } from "../../../shared/memoryDemo";
import type { WireEntry } from "../../../shared/types";

export type MemoryView = "live" | "timeline";

const VIEWS: { id: MemoryView; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "timeline", label: "Timeline" },
];

const quiet =
  "flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-sm font-medium text-ink-2 shadow-[0_1px_2px_rgb(26_29_41/0.06)] hover:text-ink aria-pressed:bg-sent-chip aria-pressed:text-sent-ink disabled:opacity-50 disabled:hover:text-ink-2";

// Who the demo is for, which agent answers, and the view: one row above everything else in the tab.
export function MemoryTopBar({
  orgId,
  customer,
  busy,
  onPick,
  append,
  agentLabel,
  live,
  view,
  onView,
  onStatements,
  onPrompts,
  panel,
  onNewConversation,
  onStartOver,
  canStartOver,
}: {
  orgId: string;
  customer: Customer;
  busy: boolean;
  onPick: (c: Customer) => void;
  append: (entries: WireEntry[]) => void;
  agentLabel: string | null;
  live: boolean;
  view: MemoryView;
  onView: (v: MemoryView) => void;
  onStatements: () => void;
  onPrompts: () => void;
  panel: "statements" | "prompts" | null;
  onNewConversation: () => void;
  onStartOver: () => void;
  canStartOver: boolean;
}) {
  return (
    <header data-panel-anchor className="flex flex-wrap items-center gap-x-3.5 gap-y-2 py-3.5">
      <span aria-hidden className="grid size-[38px] shrink-0 place-items-center rounded-full bg-sent-chip text-sm font-bold text-sent-ink">
        {initials(customer.name)}
      </span>
      <div className="min-w-0">
        <CustomerSearch orgId={orgId} current={customer} disabled={busy} onPick={onPick} append={append} />
        <p className="flex flex-wrap items-center gap-x-2.5 text-xs text-ink-3">
          <span className="font-mono">{customer.id}</span>
          {agentLabel && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className={`size-[7px] rounded-full ${live ? "bg-ok" : "bg-ink-3/40"}`} />
              {live ? `${agentLabel}, live` : agentLabel}
            </span>
          )}
        </p>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="View" className="flex rounded-full bg-line p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={view === v.id}
              onClick={() => onView(v.id)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium ${view === v.id ? "bg-surface text-ink shadow-[0_1px_3px_rgb(26_29_41/0.12)]" : "text-ink-2 hover:text-ink"}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <button onClick={onStatements} aria-pressed={panel === "statements"} className={quiet}>
          <MessagesSquare size={16} aria-hidden /> Statements
        </button>
        <button onClick={onPrompts} aria-pressed={panel === "prompts"} className={quiet}>
          <ScrollText size={16} aria-hidden /> Prompts
        </button>
        <button onClick={onNewConversation} disabled={busy || !live} className={quiet}>
          <SquarePen size={16} aria-hidden /> New conversation
        </button>
        <button onClick={onStartOver} disabled={!canStartOver} className={quiet}>
          <RotateCcw size={16} aria-hidden /> Start over
        </button>
      </div>
    </header>
  );
}
