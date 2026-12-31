import { Check, ChevronDown, Loader2 } from "lucide-react";
import { memoryRef, type CustomerScenario } from "../../../shared/suggestedScenarios";
import { suggestError } from "./ScenarioList";
import type { SuggestState } from "./suggestFlow";

// A small card at the top of Steps: pick one of this customer's suggested scenarios, then its checklist. Earlier and
// Today tick from what was sent; a scenario built on an existing memory starts with that memory ticked. Look for is
// the presenter's judgement.
export function GuideBar({
  state,
  scenario,
  onScenario,
  onOpenPrompts,
  onSuggest,
  progress,
  first,
}: {
  state: SuggestState;
  scenario: CustomerScenario | null;
  onScenario: (id: string | null) => void;
  onOpenPrompts: () => void;
  onSuggest: () => void;
  progress: { earlier: boolean; today: boolean };
  first: string;
}) {
  const scenarios = state.set?.customer ?? [];
  // Holds the picker's place while the saved set loads, so "No scenarios yet" doesn't flash first.
  if (state.status === "checking") {
    return (
      <div aria-busy="true" className="rounded-2xl bg-ground p-3.5">
        <div className="h-9 animate-pulse rounded-full bg-surface motion-reduce:animate-none" />
      </div>
    );
  }
  if (!scenarios.length) {
    const message =
      state.status === "loading"
        ? `Suggesting scenarios for ${first}…`
        : state.status === "error"
          ? suggestError(state)
          : "No scenarios yet — open Prompts and click Suggest scenarios";
    return (
      <div role={state.status === "error" ? "alert" : undefined} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-ground p-3.5 text-sm text-ink-2">
        <p className={`min-w-0 ${state.status === "error" ? "text-err" : ""}`}>{message}</p>
        {state.status === "error" ? (
          <button onClick={onSuggest} className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink shadow-card">
            Try again
          </button>
        ) : (
          state.status !== "loading" && (
            <button onClick={onOpenPrompts} className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink shadow-card">
              Open Prompts
            </button>
          )
        )}
      </div>
    );
  }
  const remembered = scenario ? memoryRef(scenario) : undefined;
  return (
    <div className="space-y-3 rounded-2xl bg-ground p-3.5 text-sm text-ink-2">
      {state.status === "loading" && (
        <p role="status" className="flex items-center gap-1.5 px-1 text-xs text-ink-3">
          <Loader2 size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
          Suggesting new scenarios for {first}…
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-err">
          <p className="min-w-0">{suggestError(state)}</p>
          <button onClick={onSuggest} className="rounded-full bg-surface px-3 py-1 font-semibold text-ink shadow-card">
            Try again
          </button>
        </div>
      )}
      <label className="relative block">
        <span className="sr-only">Scenario</span>
        <select
          value={scenario?.id ?? ""}
          onChange={(e) => onScenario(e.target.value || null)}
          className="w-full appearance-none truncate rounded-full bg-surface py-2 pl-3.5 pr-9 text-sm font-semibold text-ink shadow-[0_1px_2px_rgb(26_29_41/0.06)]"
        >
          <option value="">Pick a scenario</option>
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3" />
      </label>
      {scenario && (
        <ol aria-label="Scenario checklist" className="space-y-2 px-1">
          {scenario.earlier ? (
            <Item done={progress.earlier}>
              Earlier, {first} said <q className="text-ink-3">{scenario.earlier}</q>
            </Item>
          ) : (
            <Item done>Already in memory: {remembered?.label ?? "an earlier memory"}</Item>
          )}
          <Item done={progress.today}>{scenario.earlier ? "Today, in a new conversation" : "Today"}</Item>
          <li className="flex min-w-0 items-start gap-2 text-ink-3">
            <span aria-hidden className="mt-px size-5 shrink-0 rounded-full border-2 border-ink-3/50" />
            <span>Look for: {scenario.lookFor}</span>
          </li>
        </ol>
      )}
    </div>
  );
}

function Item({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 items-start gap-2">
      {done ? (
        <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-ok text-surface">
          <Check size={12} strokeWidth={3} />
        </span>
      ) : (
        <span aria-hidden className="size-5 shrink-0 rounded-full border-2 border-ink-3" />
      )}
      <span className="sr-only">{done ? "Done: " : "Not yet: "}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}
