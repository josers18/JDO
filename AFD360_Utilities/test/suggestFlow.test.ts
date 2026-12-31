import { describe, expect, it } from "vitest";
import { suggestFlow, type SuggestState } from "../web/src/agentMemory/suggestFlow.ts";
import type { SuggestionSet } from "../shared/suggestedScenarios.ts";
import type { WireEntry } from "../shared/types.ts";

// A promise the test settles by hand, to put replies in any order.
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const set = (customerId: string, title: string): SuggestionSet => ({
  orgId: "org-1", customerId, customerName: customerId, createdAt: "2026-12-31T17:42:00.000Z", gaps: [], trimmed: false, banker: [],
  customer: [{ id: "c1", title, earlier: null, today: "t", packs: [], lookFor: "", cumulus: "c", claude: "k", evidence: [] }],
});
const wire = (label: string) => [{ label } as WireEntry];
const A = { id: "A", name: "Ann" };
const B = { id: "B", name: "Bo" };

function harness() {
  const loads = new Map<string, ReturnType<typeof later<{ set: SuggestionSet | null; wire: WireEntry[] }>>[]>();
  const runs: { id: string; reply: ReturnType<typeof later<{ set: SuggestionSet; saveError?: string; wire: WireEntry[] }>> }[] = [];
  const states: SuggestState[] = [];
  const wires: string[] = [];
  let cleared = 0;
  const flow = suggestFlow({
    load: (id) => {
      const l = later<{ set: SuggestionSet | null; wire: WireEntry[] }>();
      loads.set(id, [...(loads.get(id) ?? []), l]);
      return l.promise;
    },
    suggest: (id) => {
      const reply = later<{ set: SuggestionSet; saveError?: string; wire: WireEntry[] }>();
      runs.push({ id, reply });
      return reply.promise;
    },
    onState: (s) => states.push(s),
    onWire: (w) => wires.push(...w.map((e) => e.label)),
    onNewSet: () => cleared++,
  });
  return { flow, loads, runs, states, wires, last: () => states.at(-1)!, cleared: () => cleared };
}

describe("suggest flow", () => {
  // "No scenarios yet" must not flash while the saved set is on its way.
  it("checks for a saved set before saying there is none", async () => {
    const h = harness();
    h.flow.select(A);
    expect(h.last().status).toBe("checking");
    h.loads.get("A")![0].resolve({ set: null, wire: [] });
    await tick();
    expect(h.last().status).toBe("idle");
  });

  it("shows the saved set", async () => {
    const h = harness();
    h.flow.select(A);
    h.loads.get("A")![0].resolve({ set: set("A", "saved"), wire: wire("load") });
    await tick();
    expect(h.last()).toMatchObject({ status: "ready", set: { customer: [{ title: "saved" }] } });
    expect(h.wires).toEqual(["load"]);
  });

  it("keeps the old set on screen while a new one is made, and swaps it in", async () => {
    const h = harness();
    h.flow.select(A);
    h.loads.get("A")![0].resolve({ set: set("A", "old"), wire: [] });
    await tick();
    h.flow.run();
    expect(h.last()).toMatchObject({ status: "loading", set: { customer: [{ title: "old" }] } });
    h.runs[0].reply.resolve({ set: set("A", "new"), wire: wire("suggest") });
    await tick();
    expect(h.last()).toMatchObject({ status: "ready", set: { customer: [{ title: "new" }] } });
    expect(h.cleared()).toBe(1);
  });

  it("passes on a save warning with the new set", async () => {
    const h = harness();
    h.flow.select(A);
    h.flow.run();
    h.runs[0].reply.resolve({ set: set("A", "new"), saveError: "Couldn't save", wire: [] });
    await tick();
    expect(h.last()).toMatchObject({ status: "ready", notice: "Couldn't save" });
  });

  it("keeps the old set under an error", async () => {
    const h = harness();
    h.flow.select(A);
    h.loads.get("A")![0].resolve({ set: set("A", "old"), wire: [] });
    await tick();
    h.flow.run();
    h.runs[0].reply.reject(Object.assign(new Error("The template didn't reply in time."), { wire: wire("timeout") }));
    await tick();
    expect(h.last()).toMatchObject({ status: "error", error: "The template didn't reply in time.", set: { customer: [{ title: "old" }] } });
    expect(h.wires).toContain("timeout");
  });

  it("drops a reply for a customer who is no longer selected", async () => {
    const h = harness();
    h.flow.select(A);
    h.flow.run();
    h.flow.select(B);
    h.loads.get("B")![0].resolve({ set: null, wire: [] });
    h.runs[0].reply.resolve({ set: set("A", "new"), wire: wire("suggest") });
    await tick();
    expect(h.last()).toEqual({ status: "idle" });
    expect(h.wires).not.toContain("suggest");
  });

  // A → B → A while A's suggestion runs: A comes back still suggesting, a second click doesn't start another run,
  // and A's reply lands when it arrives.
  it("picks a running suggestion back up after switching away and back", async () => {
    const h = harness();
    h.flow.select(A);
    h.loads.get("A")![0].resolve({ set: set("A", "old"), wire: [] });
    await tick();
    h.flow.run();
    h.flow.select(B);
    h.flow.select(A);
    expect(h.last().status).toBe("loading");
    h.loads.get("A")![1].resolve({ set: set("A", "old"), wire: [] });
    await tick();
    expect(h.last()).toMatchObject({ status: "loading", set: { customer: [{ title: "old" }] } });
    h.flow.run();
    expect(h.runs).toHaveLength(1);
    h.runs[0].reply.resolve({ set: set("A", "new"), wire: [] });
    await tick();
    expect(h.last()).toMatchObject({ status: "ready", set: { customer: [{ title: "new" }] } });
  });

  it("doesn't let a late saved-set load replace a newer set", async () => {
    const h = harness();
    h.flow.select(A);
    h.flow.run();
    h.runs[0].reply.resolve({ set: set("A", "new"), wire: [] });
    await tick();
    h.loads.get("A")![0].resolve({ set: set("A", "old"), wire: [] });
    await tick();
    expect(h.last()).toMatchObject({ status: "ready", set: { customer: [{ title: "new" }] } });
  });

  it("treats a failed saved-set load as no set", async () => {
    const h = harness();
    h.flow.select(A);
    h.loads.get("A")![0].reject(Object.assign(new Error("down"), { wire: wire("load failed") }));
    await tick();
    expect(h.last()).toEqual({ status: "idle" });
    expect(h.wires).toEqual(["load failed"]);
  });
});
