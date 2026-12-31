import { useState } from "react";
import { Check, Copy, Loader2, Plus } from "lucide-react";
import { CLAUDE_INSTRUCTIONS } from "../../../shared/memoryDemo";
import { evidenceLine, type BankerScenario, type CustomerScenario, type SuggestionSet } from "../../../shared/suggestedScenarios";
import type { SuggestState } from "./suggestFlow";

// With a set still on screen the failure is about the new one; without one there's nothing to show.
export const suggestError = (state: SuggestState) => `${state.set ? "Couldn't suggest new scenarios" : "No scenarios"}: ${state.error}`;

// The Suggest scenarios button, in the Prompts header.
export function SuggestButton({ state, onSuggest }: { state: SuggestState; onSuggest: () => void }) {
  const loading = state.status === "loading";
  return (
    <button
      onClick={onSuggest}
      disabled={loading}
      className="flex items-center gap-1.5 rounded-full bg-action px-3.5 py-1.5 text-sm font-semibold text-action-ink shadow-card disabled:opacity-70"
    >
      {loading && <Loader2 size={14} aria-hidden className="animate-spin" />}
      {loading ? "Suggesting…" : "Suggest scenarios"}
    </button>
  );
}

// Scenarios suggested for this customer from their memories and context packs, each with what it rests on. Customer
// scenarios insert their lines into the composer; banker scenarios are prompts for Cumulus Assistant or Claude.
export function ScenarioList({ first, state, onSuggest, onInsert }: { first: string; state: SuggestState; onSuggest: () => void; onInsert: (text: string) => void }) {
  const set = state.set;
  return (
    <div className="-mx-1 min-h-0 space-y-3 overflow-y-auto px-1 pb-1">
      {state.status === "loading" && (
        <p role="status" className="rounded-xl bg-tint px-3 py-2 text-sm text-ink-2">
          Reading {first}'s memories and 9 context packs, then writing scenarios. This takes about a minute.
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className="space-y-2 rounded-xl bg-err/10 px-3 py-2.5 text-sm text-err">
          <p>{suggestError(state)}</p>
          <button onClick={onSuggest} className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink shadow-card">
            Try again
          </button>
        </div>
      )}
      {!set && state.status === "idle" && (
        <p className="px-1 text-sm text-ink-2">Suggest scenarios reads {first}'s memories and bank data and writes scenarios built on what's there.</p>
      )}
      {!set && (state.status === "loading" || state.status === "checking") && <Skeleton />}
      {set && (
        <div className={state.status === "loading" ? "opacity-50" : ""}>
          <Notes set={set} notice={state.notice} />
          <ul className="mt-2 space-y-2">
            {set.customer.map((s) => (
              <CustomerCard key={s.id} scenario={s} onInsert={onInsert} />
            ))}
          </ul>
          {set.banker.length > 0 && (
            <>
              <h4 className="mt-4 px-1 text-sm font-semibold">Banker prompts</h4>
              <p className="px-1 text-xs text-ink-3">For Cumulus Assistant or Claude, not this agent.</p>
              <ul className="mt-2 space-y-2">
                {set.banker.map((s) => (
                  <BankerCard key={s.id} scenario={s} />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <Instructions />
    </div>
  );
}

function Notes({ set, notice }: { set: SuggestionSet; notice?: string }) {
  const at = new Date(set.createdAt);
  const today = at.toDateString() === new Date().toDateString();
  const when = at.toLocaleString([], today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="space-y-0.5 px-1 text-xs text-ink-3">
      {notice && (
        <p role="alert" className="text-err">
          {notice}
        </p>
      )}
      <p>Suggested {when}</p>
      {set.gaps.map((g) => (
        <p key={g}>{g}</p>
      ))}
      {set.trimmed && <p>The profile was trimmed to its newest records.</p>}
    </div>
  );
}

function CustomerCard({ scenario: s, onInsert }: { scenario: CustomerScenario; onInsert: (text: string) => void }) {
  return (
    <li className="space-y-2 rounded-xl bg-ground p-3">
      <Heading title={s.title} evidence={evidenceLine(s.evidence)} />
      {s.earlier && <Line label="Earlier" text={s.earlier} onInsert={onInsert} />}
      <Line label={s.earlier ? "Today, in a new conversation" : "Today"} text={s.today} onInsert={onInsert} />
      <p className="text-xs leading-snug text-ink-3">Look for: {s.lookFor}</p>
      <div className="flex flex-wrap gap-1.5">
        <CopyButton label="Cumulus prompt" text={s.cumulus} />
        <CopyButton label="Claude prompt" text={s.claude} />
      </div>
    </li>
  );
}

function BankerCard({ scenario: s }: { scenario: BankerScenario }) {
  return (
    <li className="space-y-2 rounded-xl bg-ground p-3">
      <Heading title={s.title} evidence={evidenceLine(s.evidence)} />
      <p className="text-sm leading-snug text-ink-2">{s.cumulus}</p>
      <p className="text-xs leading-snug text-ink-3">Look for: {s.lookFor}</p>
      <div className="flex flex-wrap gap-1.5">
        <CopyButton label="Cumulus prompt" text={s.cumulus} />
        <CopyButton label="Claude prompt" text={s.claude} />
      </div>
    </li>
  );
}

function Heading({ title, evidence }: { title: string; evidence: string }) {
  return (
    <div>
      <h4 className="text-sm font-semibold">{title}</h4>
      <p className="mt-0.5 text-xs leading-snug text-ink-3">{evidence}</p>
    </div>
  );
}

function Line({ label, text, onInsert }: { label: string; text: string; onInsert: (text: string) => void }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-ink-2">{label}</p>
      <button
        onClick={() => onInsert(text)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-xl bg-tint px-3 py-2 text-left text-sm leading-snug text-ink hover:bg-sent"
      >
        <span>{text}</span>
        <Plus size={15} aria-hidden className="mt-0.5 text-ink-3" />
      </button>
    </div>
  );
}

function Instructions() {
  return (
    <details className="rounded-xl bg-ground p-3">
      <summary className="cursor-pointer text-sm font-semibold">Claude/ChatGPT instructions</summary>
      <p className="mt-1 text-xs text-ink-3">Paste once into a Claude project or a ChatGPT custom GPT that has the Data 360 MCP tools.</p>
      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-tint p-2 font-mono text-xs text-ink-2">{CLAUDE_INSTRUCTIONS}</pre>
      <div className="mt-2">
        <CopyButton label="Copy instructions" text={CLAUDE_INSTRUCTIONS} />
      </div>
    </details>
  );
}

function Skeleton() {
  return (
    <ul aria-hidden className="space-y-2">
      {[0, 1, 2].map((i) => (
        <li key={i} className="h-36 animate-pulse rounded-xl bg-ground motion-reduce:animate-none" />
      ))}
    </ul>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <button onClick={copy} title={text} className="flex items-center gap-1 rounded-lg bg-tint px-2.5 py-1 text-xs font-medium text-ink-2 hover:text-ink">
      {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />} {copied ? "Copied" : label}
    </button>
  );
}
