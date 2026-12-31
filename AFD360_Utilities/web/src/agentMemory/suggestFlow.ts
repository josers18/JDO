import type { SuggestionSet } from "../../../shared/suggestedScenarios";
import type { WireEntry } from "../../../shared/types";

// The Memory tab's suggested scenarios for whichever customer is selected: the saved set, and the Suggest scenarios
// click that makes a new one. Kept apart from React so the customer-switching races can be tested.

// checking: looking for a saved set, so nothing says "none yet" before the answer is in.
export type SuggestState = { status: "checking" | "idle" | "loading" | "error" | "ready"; set?: SuggestionSet; error?: string; notice?: string };

export interface SuggestFlowDeps {
  load(customerId: string): Promise<{ set: SuggestionSet | null; wire: WireEntry[] }>;
  suggest(customerId: string, name: string): Promise<{ set: SuggestionSet; saveError?: string; wire: WireEntry[] }>;
  onState(state: SuggestState): void;
  onWire(wire: WireEntry[]): void;
  // A new set replaced the old one, so a scenario picked from the old set no longer exists.
  onNewSet(): void;
}

const wireOf = (e: unknown) => (e as { wire?: WireEntry[] } | null)?.wire;

export function suggestFlow(deps: SuggestFlowDeps) {
  let who: { id: string; name: string } | null = null;
  let state: SuggestState = { status: "checking" };
  // Customers whose Suggest click is still running, so coming back to one shows it running and can't start a second.
  const running = new Set<string>();
  const emit = (s: SuggestState) => {
    state = s;
    deps.onState(s);
  };
  const current = (id: string) => who?.id === id;

  return {
    select(customer: { id: string; name: string }) {
      const id = customer.id;
      who = { id, name: customer.name };
      emit(running.has(id) ? { status: "loading" } : { status: "checking" });
      deps.load(id).then(
        (r) => {
          if (!current(id)) return;
          deps.onWire(r.wire);
          if (state.set) return; // a run that finished first has the newer set
          if (state.status === "checking") emit(r.set ? { status: "ready", set: r.set } : { status: "idle" });
          else if (r.set) emit({ ...state, set: r.set }); // still suggesting, or failed: show the saved set under it
        },
        (e) => {
          if (!current(id)) return;
          const w = wireOf(e);
          if (w) deps.onWire(w);
          if (state.status === "checking") emit({ status: "idle" });
        },
      );
    },

    run() {
      if (!who || running.has(who.id)) return;
      const { id, name } = who;
      running.add(id);
      emit({ status: "loading", set: state.set });
      deps.suggest(id, name).then(
        (r) => {
          running.delete(id);
          if (!current(id)) return; // saved on the server; the next visit loads it
          deps.onWire(r.wire);
          deps.onNewSet();
          emit({ status: "ready", set: r.set, ...(r.saveError ? { notice: r.saveError } : {}) });
        },
        (e) => {
          running.delete(id);
          if (!current(id)) return;
          const w = wireOf(e);
          if (w) deps.onWire(w);
          emit({ status: "error", set: state.set, error: (e as Error).message });
        },
      );
    },
  };
}
