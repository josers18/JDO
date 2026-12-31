import { Check, ChevronDown } from "lucide-react";
import type { Scenario } from "../../../shared/memoryDemo";

// A small card at the top of Steps: pick a scenario, then its checklist. Earlier and Today tick from what was sent;
// Look for is the presenter's judgement.
export function GuideBar({
  scenarios,
  scenario,
  onScenario,
  progress,
  first,
}: {
  scenarios: Scenario[];
  scenario: Scenario | null;
  onScenario: (id: string | null) => void;
  progress: { earlier: boolean; today: boolean };
  first: string;
}) {
  return (
    <div className="space-y-3 rounded-2xl bg-ground p-3.5 text-sm text-ink-2">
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
          <Item done={progress.earlier}>
            Earlier, {first} said <q className="text-ink-3">{scenario.earlier[0]}</q>
          </Item>
          <Item done={progress.today}>Today, in a new conversation</Item>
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
