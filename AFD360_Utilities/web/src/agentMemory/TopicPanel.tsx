import { useState } from "react";
import { Plus } from "lucide-react";
import { TOPICS } from "../../../shared/memoryDemo";
import { ScenarioList } from "./ScenarioList";

const SCENARIOS_TAB = "Scenarios";

// Things the customer might say, by topic, after the context-pack scenarios. Picking one fills the message box;
// nothing is sent until Send.
export function TopicPanel({
  customer,
  owner,
  onInsert,
}: {
  customer: string;
  owner: { name: string; id: string };
  onInsert: (text: string) => void;
}) {
  const names = [SCENARIOS_TAB, ...Object.keys(TOPICS)];
  const [topic, setTopic] = useState(names[0]!);
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold">What {customer} might say</h3>
        <p className="mt-0.5 text-xs text-ink-3">Pick a statement to fill the message box.</p>
      </div>
      <div role="tablist" aria-label="Topics" className="flex flex-wrap gap-1.5">
        {names.map((n) => (
          <button
            key={n}
            role="tab"
            aria-selected={n === topic}
            onClick={() => setTopic(n)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${n === topic ? "bg-sent-chip text-sent-ink" : "bg-tint text-ink-2 hover:text-ink"}`}
          >
            {n}
          </button>
        ))}
      </div>
      {topic === SCENARIOS_TAB ? (
        <ScenarioList owner={owner} onInsert={onInsert} />
      ) : (
        <ul className="-mx-1 min-h-0 space-y-1 overflow-y-auto px-1 pb-1">
          {TOPICS[topic]!.map((s) => (
            <li key={s}>
              <button
                onClick={() => onInsert(s)}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-xl bg-tint px-3 py-2.5 text-left text-sm leading-snug text-ink hover:bg-sent"
              >
                <span>{s}</span>
                <Plus size={15} aria-hidden className="mt-0.5 text-ink-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
