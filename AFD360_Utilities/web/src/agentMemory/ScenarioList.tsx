import { useState } from "react";
import { Check, Copy, Plus } from "lucide-react";
import { SCENARIOS, fillPrompt, type Scenario } from "../../../shared/memoryDemo";

// Context-pack scenarios: a remark to record first, then a request in a new conversation that needs the bank's data.
// The prompt buttons copy the same scenario for Cumulus Assistant or Claude/ChatGPT, filled in for this customer.
export function ScenarioList({ owner, onInsert }: { owner: { name: string; id: string }; onInsert: (text: string) => void }) {
  const customer = SCENARIOS.filter((s) => s.audience === "customer");
  const banker = SCENARIOS.filter((s) => s.audience === "banker");
  return (
    <ul className="-mx-1 min-h-0 space-y-2 overflow-y-auto px-1 pb-1">
      {customer.map((s) => (
        <Card key={s.id} scenario={s} owner={owner}>
          <Line label="Earlier" lines={s.earlier} onInsert={onInsert} />
          <Line label="Today, in a new conversation" lines={[s.today]} onInsert={onInsert} />
        </Card>
      ))}
      <li className="px-1 pt-2">
        <h4 className="text-sm font-semibold">Banker prompts</h4>
        <p className="mt-0.5 text-xs text-ink-3">For Cumulus Assistant or Claude, not this agent.</p>
      </li>
      {banker.map((s) => (
        <Card key={s.id} scenario={s} owner={owner}>
          <p className="text-sm leading-snug text-ink-2">{s.today}</p>
        </Card>
      ))}
    </ul>
  );
}

function Card({ scenario, owner, children }: { scenario: Scenario; owner: { name: string; id: string }; children: React.ReactNode }) {
  return (
    <li className="space-y-2 rounded-xl bg-ground p-3">
      <h4 className="text-sm font-semibold">{scenario.title}</h4>
      {children}
      <p className="text-xs leading-snug text-ink-3">Look for: {scenario.lookFor}</p>
      <div className="flex flex-wrap gap-1.5">
        <CopyButton label="Cumulus prompt" text={scenario.cumulus} />
        <CopyButton label="Claude prompt" text={fillPrompt(scenario.claude, owner)} />
      </div>
    </li>
  );
}

function Line({ label, lines, onInsert }: { label: string; lines: string[]; onInsert: (text: string) => void }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-ink-2">{label}</p>
      {lines.map((t) => (
        <button
          key={t}
          onClick={() => onInsert(t)}
          className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-xl bg-tint px-3 py-2 text-left text-sm leading-snug text-ink hover:bg-sent"
        >
          <span>{t}</span>
          <Plus size={15} aria-hidden className="mt-0.5 text-ink-3" />
        </button>
      ))}
    </div>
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
