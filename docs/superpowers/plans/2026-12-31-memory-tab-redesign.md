# Memory Tab Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the AFD360 Memory tab into the approved design: a Live view (the customer widget plus Behind the
scenes, with Steps, All calls and Memory tabs), a Timeline toggle and the Messenger look. Customer_Context_Agent v15
gets one context action per pack, so Steps can name the pack it read.

**Architecture:**
- Pure logic goes in `shared/`, tested with vitest:
  - `memoryDemo.ts` step titles and the pack map;
  - new `memoryStory.ts` for Steps, the summary line and extraction state;
  - new `memoryTimeline.ts` for sessions, Timeline columns and guide progress.
- `web/src/agentMemory/` components stay thin. `AgentMemoryModule.tsx` keeps the flows (send, decide, afterTurn) and
  now holds a list of this session's conversations instead of one.
- The Messenger look is a scoped stylesheet on the tab's root.

**Tech Stack:** React 19, TypeScript, Tailwind v4, `lucide-react`, vitest, Agent Script (`sf agent`), Express 5.

**Spec:** `docs/superpowers/specs/2026-12-30-memory-tab-redesign-design.md` (main `6221b2e19`).

**Where:**
- Worktree `/tmp/afd-scenarios/AFD360_Utilities`, new branch `feat/memory-tab-redesign` off `feat/context-pack-scenarios`
  (PR #276). The PR goes against `feat/context-pack-scenarios`.
- The branch dev servers are already running there (API 3011, web 5174).

## Global Constraints

- Steps show real data only:
  - only real HTTP calls show a status;
  - step facts are the Salesforce-clock duration;
  - memories appear inline only where a Beacon read returned them.
- Nothing changes in the org without a visible approval. Julie `001am00000qvjsAAAQ` and Rachel `001am00000qvjsCAAQ` keep
  `writeBlock`. Live testing writes only to Nigel `001am00000qvjsGAAQ`.
- Progress messages are customer-visible, so they use customer words. Internal names (pack API names) appear only in the
  tab, through the shared map.
- Messenger tokens apply inside the Memory tab only and stay light under all 17 themes. The rail keeps the app theme.
- Tokens: ground `#F3F4F8`, surface `#FFFFFF`, line `#ECEDF2`, ink `#1A1D29`, ink-2 `#474B5C`, ink-3 `#676B7D`, sent
  `#EEF2FF`, sent-line `#D5E0FF`, sent-ink `#1F3A9E`, sent-chip `#E3EAFF`, recv `#FFF5E0`, recv-line `#F5E3B8`, recv-ink
  `#7A5200`, ok `#1E7A50`, live `#F2B33D`, action `#2445B5`, action-ink `#FFFFFF`, tint `#F3F4F8`.
- Fonts: DM Sans and JetBrains Mono, self-hosted with `@fontsource-variable`. No CDN.
- 900–2560 px with no horizontal page scroll. The Timeline board may scroll inside its own container.
- Polling stays at 10 s (`WATCH_EVERY_MS`). The extraction step stalls at 5 minutes (`STALL_MS = 300_000`).
- Craft floor:
  - no eyebrows, nested cards or KPI tiles;
  - `lucide-react` icons only;
  - mono only for IDs, JSON, timings and pack names;
  - contrast ≥ 4.5:1;
  - one motion moment: the extraction step completing into the memory, honoring `prefers-reduced-motion`.
- `sf` commands carry `-o jdo-gj9q5q --json`. Publishing or activating needs the user's explicit yes. The rollback is
  `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent --version 14`.
- Before each commit, run `npm run typecheck` and `npm test`. Commits end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never commit `aiAgents/`, `aiAgentDefinitionVersions/`, `vite.branch.local.ts`, `data/`, `node_modules`, or the
  Cumulus_Assistant leftovers.

## Review Focus

1. **A turn with no steps** (small talk) or a stream that failed mid-turn: Steps shows the turn with its `Send message`
   row and no empty spine or crash. Tested in Task 4.
2. **Two notes in one session before the first memory lands:** each running step completes in order, one per new
   memory, and neither completes twice. Tested in Task 4.
3. **Customer switched while extraction runs:** the old customer's timer stops and no step resolves against the new
   customer's memories. Covered by the epoch guard in Task 7 and checked live in Task 12.
4. **Usage not landed yet**, or never: the summary says "tokens pending" instead of 0. Tested in Task 4.
5. **A scenario line sent with different spacing or case:** the guide still ticks. Tested in Task 5.

---

### Task 1: v15 agent spec (gate)

**Files:**
- Modify: `AFD360_Utilities/salesforce/Customer_Context_Agent-AgentSpec.md`

- [ ] **Step 1:** Create the branch: `git -C /tmp/afd-scenarios switch -c feat/memory-tab-redesign`.
- [ ] **Step 2:** Update the spec:
  - **Status:** v14 is active, v14 is the rollback for v15, and v15 is planned.
  - Add a "v15: one context action per pack" section that covers:
    - the six definitions and their progress messages (table below);
    - the `look_up` replacement;
    - the instruction edits;
    - the before_reasoning default load, unchanged ("Loading customer context...");
    - the verification utterances.

  | Definition | Reasoning tool | `contextPack` | Progress message |
  |---|---|---|---|
  | `check_cases` | `cases` | `Service_Case_Context` | "Checking your cases..." |
  | `check_accounts` | `accounts` | `Financial_Accounts_Context` | "Checking your accounts..." |
  | `check_transactions` | `transactions` | `Transaction_Activity_Context` | "Checking your recent transactions..." |
  | `check_contact_details` | `contact_details` | `Contact_Points_Context` | "Checking your contact details..." |
  | `check_retirement_plan` | `retirement_plan` | `Wealth_Client_Context` | "Checking your retirement plan..." |
  | `check_goals` | `goals` | `Client_Goals_Context` | "Checking your goals..." |

  Each definition targets `apex://AgentMemoryContext` with the same inputs and outputs as `get_customer_context`. The
  reasoning tool binds `with contextPack = "<pack>"`, `individualId` and `conversationId` like `look_up`. The
  instructions replace each `{!@actions.look_up} with "<pack>"` with the matching tool, keeping every routing rule.
  Verification on Nigel with `--use-live-actions`:
  - "My paycheck didn't show up" → `cases` + `accounts`;
  - "My card got declined at dinner" → `cases` + `transactions`;
  - "Am I on track to retire?" → `retirement_plan` only;
  - "Where do my alerts go?" → `contact_details`;
  - paycheck, then "yes" → `update_case` + the note.
- [ ] **Step 3: STOP.** Show the user the spec section and wait for approval. No `.agent` edit before then.

### Task 2: Build, preview and publish v15

**Files:**
- Modify: `AFD360_Utilities/salesforce/force-app/main/default/aiAuthoringBundles/Customer_Context_Agent/Customer_Context_Agent.agent`

**Interfaces:**
- Produces: the progress messages from Task 1's table, verbatim. Task 3 maps them.

- [ ] **Step 1:** Load the `developing-agentforce` skill. Add the six definitions, swap `look_up` for the six tools, and
  edit the instructions as in Task 1.
- [ ] **Step 2:** Run `sf agent validate authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent`.
  Expected: no errors.
- [ ] **Step 3:** Preview with `--use-live-actions --authoring-bundle Customer_Context_Agent` and send the Task 1
  utterances. Read the traces and confirm each tool and pack. Fix and repeat until each one routes as specified.
- [ ] **Step 4: STOP.** Report the trace results and ask the user to approve publishing and activating v15.
- [ ] **Step 5:** After the yes, publish (`sf agent publish authoring-bundle`) and activate (`sf agent activate`). Then
  preview with `--api-name` and run the paycheck utterance once.
- [ ] **Step 6:** Add an "As built (v15)" note to the spec, then commit the `.agent` and the spec:
  `feat(afd360): Customer_Context_Agent v15 reads each context pack through its own action`.

### Task 3: Step titles and the pack map

**Files:**
- Modify: `AFD360_Utilities/shared/memoryDemo.ts` (next to `ACTIONS`, `actionLabel`, `stepKind`)
- Test: `AFD360_Utilities/test/memoryDemo.test.ts`

**Interfaces:**
- Produces:
  - `packOf(label: string): string | undefined` returns the pack API name;
  - `stepTitle(label: string): string` returns the past-tense plain title;
  - `stepKind` returns `"read"` for pack messages.

- [ ] **Step 1: Write failing tests**

```ts
it("maps each v15 progress message to its pack", () => {
  expect(packOf("Checking your cases...")).toBe("Service_Case_Context");
  expect(packOf("Checking your recent transactions...")).toBe("Transaction_Activity_Context");
  expect(packOf("Checking your retirement plan...")).toBe("Wealth_Client_Context");
  expect(packOf("Loading customer context...")).toBeUndefined();
});
it("titles steps in the past tense", () => {
  expect(stepTitle("Checking your cases...")).toBe("Checked your cases");
  expect(stepTitle("Loading customer context...")).toBe("Read what they said before");
  expect(stepTitle("Recording the note...")).toBe("Saved a note to Agent Memory");
  expect(stepTitle("Updating your case...")).toBe("Updated your case");
  expect(stepTitle("Something new...")).toBe("Something new");
});
it("counts pack checks as reads", () => expect(stepKind("Checking your goals...")).toBe("read"));
```

- [ ] **Step 2:** Run `npx vitest run test/memoryDemo.test.ts`. Expected: FAIL, `packOf` not exported.
- [ ] **Step 3:** Implement a `PACK_STEPS: [RegExp, pack, title][]` table covering the six messages, `packOf`, and
  `stepTitle`:
  - pack title;
  - else `actionLabel`;
  - else default-context → "Read what they said before";
  - write → "Saved a note to Agent Memory";
  - else the label without its trailing "...".
  Then make `stepKind` check `packOf` before the regexes.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(afd360): name the pack and step for v15 progress messages`.

### Task 4: The Steps story, summary and extraction state

**Files:**
- Create: `AFD360_Utilities/shared/memoryStory.ts`
- Test: `AFD360_Utilities/test/memoryStory.test.ts` (fixture streams built inline from
  `ProgressIndicator`/`Confirm`/`Inform` events, like `turnStats.test.ts`)
- Modify: `AFD360_Utilities/shared/memoryDemo.ts`. Remove `wireKpis`/`WireKpis` and their tests once Task 9 drops the
  tiles; do it in Task 9's commit.

**Interfaces:**
- Consumes: `turnStats`, `streamsByTurn` (turnStats.ts), `stepKind`/`stepTitle`/`packOf` (Task 3), `describeWire`/`groupWire`,
  `proposalInputs` (confirm.ts), `Message`/`WireEntry` (types.ts).
- Produces:

```ts
export type StoryKind = "read" | "write" | "action" | "other" | "approval" | "call";
export interface StoryStep {
  id: string;
  kind: StoryKind;
  title: string;
  pack?: string;                 // mono label on read steps
  inputs?: { label: string; value: string }[]; // approval: the Confirm inputs
  answer?: "approved" | "declined" | "pending";
  durationMs: number | null;     // Salesforce clock for stream steps, wire duration for calls
  status?: number;               // calls only
  wireId?: string;               // calls: opens Sent/Received
  events?: unknown[];            // stream steps: their raw events
}
export interface TurnStory { turn: number; said: string; steps: StoryStep[]; wrote: boolean; endedAt: string }
export function turnStories(messages: Message[], wire: WireEntry[]): TurnStory[];
export interface Summary { turns: number; calls: number; tokens: number; tokensPending: boolean }
export function storySummary(wire: WireEntry[], tokensOf: (traceId: string) => number | undefined): Summary;
export const STALL_MS = 300_000;
export type Extraction = { turn: number; state: "running" | "done" | "stalled"; memoryId?: string; elapsedMs: number };
export function extractions(stories: TurnStory[], arrivals: { memoryId: string; at: number }[], now: number): Extraction[];
```

- [ ] **Step 1: Write failing tests**
  - `turnStories`:
    - a turn whose stream has "Loading customer context...", "Checking your cases..." and "Recording the note..."
      gives the steps `call` (Send message, status 200, the wire duration), `read` (no pack), `read` (pack
      `Service_Case_Context`) and `write`, with `wrote: true`;
    - a turn with a `Confirm` message gives an `approval` step whose inputs include `Case Number` → `00001690`, and
      whose `answer` follows the agent message's `confirm.status` (`approved` → `"approved"`, `rejected` → `"declined"`,
      otherwise `"pending"`);
    - a turn with no progress events gives only the `call` step;
    - a stream with no events (failed mid-turn) gives only the `call` step with its status.
  - `storySummary`:
    - `calls` equals `wire.length`;
    - with one of two turns' usage known, `tokensPending` is true and `tokens` is the known sum;
    - with no streams, `{turns:0, calls:n, tokens:0, tokensPending:false}`.
  - `extractions`:
    - two writing turns and one arrival give turn 1 `done` with that memoryId and turn 2 `running`;
    - a second arrival completes turn 2;
    - an arrival is never used twice;
    - a running turn whose `now - endedAt ≥ STALL_MS` is `stalled`.
- [ ] **Step 2:** Run `npx vitest run test/memoryStory.test.ts`. Expected: FAIL, the module is missing.
- [ ] **Step 3:** Implement it. Step events are the slice of the stream's events from that step's `ProgressIndicator`
  up to the next step's start, so extend `turnStats`'s step walk into a local helper rather than changing `turnStats`.
  Pairing is FIFO over writing turns in order, with arrivals sorted by `at`.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(afd360): build the Memory tab's Steps story from the stream and wire`.

### Task 5: Sessions, Timeline columns and guide progress

**Files:**
- Create: `AFD360_Utilities/shared/memoryTimeline.ts`
- Test: `AFD360_Utilities/test/memoryTimeline.test.ts`

**Interfaces:**
- Consumes: `TurnStory`, `Extraction` (Task 4), `Scenario` (memoryDemo.ts), `stripLead`.
- Produces:

```ts
export interface MemorySession { conv: Conversation; wire: WireEntry[]; startedAt: string }
export type Lane = "customer" | "agent" | "salesforce" | "memory" | "wire";
export interface TimelineCell { lane: Lane; title: string; detail?: string; pending?: boolean }
export interface TimelineColumn { session: number; turn: number; at: string; newConversation: boolean; cells: TimelineCell[]; calls: number }
export function timelineColumns(sessions: { stories: TurnStory[]; wire: WireEntry[]; startedAt: string }[], extractions: Extraction[][], arrivalsAt: Record<string, number>): TimelineColumn[];
export function guideProgress(s: Scenario, sessions: { said: string[] }[]): { earlier: boolean; today: boolean };
export const sameLine: (a: string, b: string) => boolean; // case- and whitespace-insensitive
```

- [ ] **Step 1: Write failing tests**
  - Columns:
    - two sessions of one turn each give 2 columns, the second with `newConversation: true`;
    - a Salesforce cell exists only when the turn has a `read` or `action` step;
    - the memory cell for a done extraction reads "Became a memory within N s" (N rounds the arrival minus `endedAt`
      to whole seconds);
    - a running extraction cell has `pending: true`;
    - the wire cell's `calls` counts that turn's group in `groupWire`.
  - Guide:
    - `earlier` ticks when any session's `said` matches an `earlier` line under `sameLine`, e.g.
      `"  i'm heading to Lisbon January 10 to 24 with my family. "`;
    - `today` ticks only when the `today` line was said in a session after the one that ticked `earlier`;
    - banker scenarios (`earlier: []`) return `{earlier:false, today:false}`.
- [ ] **Step 2:** Run `npx vitest run test/memoryTimeline.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(afd360): Timeline columns and scenario guide progress for the Memory tab`.

### Task 6: Messenger look and fonts

**Files:**
- Create: `AFD360_Utilities/web/src/agentMemory/messenger.css`
- Modify: `AFD360_Utilities/package.json` (add `@fontsource-variable/dm-sans`), `AFD360_Utilities/web/src/main.tsx` or
  wherever the fontsource imports live

- [ ] **Step 1:** Run `npm install @fontsource-variable/dm-sans` (see the Zscaler CA memory if TLS fails). Import it
  next to the existing fontsource imports.
- [ ] **Step 2:** Write `.memory-look { … }` with:
  - every Global Constraints token as the raw variable (`--ground`, …);
  - each `--color-*` redeclared (`--color-ground: var(--ground)` … `--color-tint: var(--tint)`). `@theme` resolves
    `--color-*` at `:root`, so overriding only `--ground` in a subtree does nothing;
  - `--font-sans: "DM Sans Variable", system-ui, sans-serif`, plus `font-family: var(--font-sans)` on the root;
  - `color-scheme: light`;
  - the Messenger shadows as `--shadow-soft` (panels) and `--shadow-widget` (the widget), from the spec.
- [ ] **Step 3:** Check by adding `memory-look` to the tab's root, switching the app to the Midnight theme at 5174 in a
  new Playwright page, and confirming the Memory tab is light while the rail is dark. Expected: ground `#F3F4F8`.
- [ ] **Step 4:** Commit: `feat(afd360): scoped Messenger look for the Memory tab`.

### Task 7: Module shell, session history and the Live/Timeline toggle

**Files:**
- Modify: `AFD360_Utilities/web/src/agentMemory/AgentMemoryModule.tsx`
- Create: `AFD360_Utilities/web/src/agentMemory/MemoryTopBar.tsx`, `GuideBar.tsx`

**Interfaces:**
- Consumes: Tasks 4–6.
- Produces, for Tasks 8–11:
  - `sessions: MemorySession[]` (oldest first, the live one last);
  - `stories: TurnStory[][]` per session;
  - `arrivals: {memoryId, at}[]`, recorded when a poll first sees an id in `newMemoryIds`;
  - `view: "live" | "timeline"` and `tab: "steps" | "calls" | "memory"` in localStorage (`afd360.memory.view`,
    `afd360.memory.tab`), defaulting to `live`/`steps`.

- [ ] **Step 1:** Replace `conv` with `sessions`:
  - **New conversation** ends the live session and appends the next one on the next send. It keeps the old session
    and does not clear `before` or `arrivals`.
  - **Customer or category change** still runs today's full `reset` (clearing sessions) and bumps `epoch`.
  - `send`/`decide`/`runTurn`/`afterTurn` operate on the last session.
  - The watch loop also stops at `STALL_MS`.
- [ ] **Step 2:** Build the top bar:
  - initials avatar, `CustomerSearch`, mono id, agent label with the live dot;
  - Live | Timeline pill toggle (`role="tablist"`);
  - quiet buttons Statements, Prompts, New conversation.
  Build the guide bar:
  - a scenario `<select>` over customer scenarios;
  - checklist rows from `guideProgress`, with "Look for" never ticked.
- [ ] **Step 3:** Lay out the Live view: the widget column (`w-[432px]`, `w-[360px]` below 1280 px) beside Behind the
  scenes (`minmax(0,1fr)`). Root gets `memory-look`. Remove `useWide` and the Wire drawer.
- [ ] **Step 4:** Run `npm run typecheck`. Expected: clean, with Tasks 8–11 slots stubbed as empty components.
- [ ] **Step 5:** Commit: `feat(afd360): Memory tab shell with session history and the Live/Timeline toggle`.

### Task 8: Customer widget

**Files:**
- Create: `AFD360_Utilities/web/src/agentMemory/CustomerWidget.tsx`
- Modify: `AFD360_Utilities/web/src/agentMemory/AgentMemoryModule.tsx` (remove `Turn`, which moves here)

- [ ] **Step 1:** Build the widget:
  - **Header:** a 38 px round bank avatar, `BANK_NAME` (new constant `"Cumulus Bank"` in `shared/memoryDemo.ts`) and
    "What {first} sees".
  - **Thread:** the customer bubble (`bg-action text-action-ink`, radius `20px 20px 6px 20px`, right-aligned); the
    agent bubble (`bg-tint`, radius `20px 20px 20px 6px`) wrapping `MessageView` parts. The approval stays through
    `onConfirm`/`ApprovalCard`. Thread-wide, only this session's messages show.
  - **Suggestion chip:** the guide's next unsaid line.
  - **Composer:** a pill textarea, "Say something as {first}", and a round send button (`aria-label="Send"`). It keeps
    Enter-to-send, the `writeBlock` notice and the error line.
  - **Empty state:** "Pick a scenario above, or type as {first}."
- [ ] **Step 2:** Run `npm run typecheck`, then commit: `feat(afd360): Messenger-style customer widget on the Memory tab`.

### Task 9: Behind the scenes: Steps and All calls

**Files:**
- Create: `AFD360_Utilities/web/src/agentMemory/BehindTheScenes.tsx`, `StepsTab.tsx`
- Modify: `AFD360_Utilities/web/src/agentMemory/MemoryWire.tsx` (becomes the All calls tab; drop the `Kpis` header),
  `AFD360_Utilities/shared/memoryDemo.ts` and `AFD360_Utilities/test/memoryDemo.test.ts` (remove `wireKpis`)

- [ ] **Step 1:** Build the Behind the scenes panel:
  - an H1 "Behind the scenes" and a mono summary from `storySummary`: `N turns · N calls · N tokens`, or
    `… · tokens pending`;
  - pill tabs Steps | All calls | Memory N, where N is the new-memory count.
- [ ] **Step 2:** Build the Steps tab:
  - Each turn is headed by the customer's quote.
  - The spine shows 32 px round markers. Read steps are soft green; the approval uses `CheckCircle2`; running steps use
    `recv`.
  - Each step shows its title, then a mono pack or the approval inputs, and right-aligned mono facts: status and
    duration for calls, duration only for stream steps.
  - The chevron expands, inline, to Sent/Received (through `WireDetail`) for calls, or to pretty-printed `events` for
    stream steps.
  - A writing turn adds the extraction step: "Turning the note into a memory" with a `m:ss` elapsed time and a
    progress bar capped at 100% of 60 s while running. Done shows "Became a memory" and the memory content inline;
    stalled shows "Still no memory" with a Refresh button.
  - Recalled memories aren't shown inline. The agent's context load runs in Apex, so no Beacon read of ours shows what
    it recalled. The default-context step stays "Read what they said before".
  - **Motion:** when done, the bar fills and the memory row fades in over 300 ms, or appears instantly under
    `prefers-reduced-motion`.
- [ ] **Step 3:** In All calls, keep the `groupWire` groups, `describeWire` rows, `WireDetail` and per-turn usage
  (`useTurnUsage`). Accept `scrollToTurn?: number` for the Timeline link.
- [ ] **Step 4:** Remove `wireKpis`/`WireKpis` and their tests. Run `npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(afd360): Steps and All calls tabs in Behind the scenes`.

### Task 10: Memory tab

**Files:**
- Modify: `AFD360_Utilities/web/src/agentMemory/MemoryCards.tsx`

- [ ] **Step 1:** Render it as the Memory tab body:
  - a list, not a grid, with no outer card (the panel is the card);
  - each row shows content, confidence, category, a mono memoryId and a "New" badge for fresh memories;
  - a row opens the existing dialog with the raw JSON;
  - keep the category form, Refresh and Show more.
- [ ] **Step 2:** Run `npm run typecheck`, then commit: `feat(afd360): Memory tab lists every memory with its IDs`.

### Task 11: Timeline view

**Files:**
- Create: `AFD360_Utilities/web/src/agentMemory/TimelineView.tsx`

- [ ] **Step 1:** Build the board from `timelineColumns`:
  - a grid of `168px repeat(N, minmax(220px, 1fr))` inside an `overflow-x-auto` container;
  - lane labels with round tint icons (`User`, `Bot`, `Database`, `Brain`, `Activity`);
  - the column header shows the turn and time;
  - a dashed break with a "New conversation" tag on `newConversation`;
  - the `#F7F9FF` customer row and the `#FFFAF0` memory row from the mock;
  - a wire cell "N calls ›" switches to Live → All calls with `scrollToTurn`.
  Empty state: "Send a message to start the timeline."
- [ ] **Step 2:** Run `npm run typecheck`, then commit: `feat(afd360): Timeline view of the Memory tab across conversations`.

### Task 12: Statements and Prompts sheets, cleanup, docs and live verification

**Files:**
- Create: `AFD360_Utilities/web/src/agentMemory/SideSheet.tsx`
- Modify: `TopicPanel.tsx` (topics only, inside the Statements sheet), `ScenarioList.tsx` (the Prompts sheet: customer
  cards with their copy buttons, plus banker prompts), `AFD360_Utilities/README.md`, `AFD360_Utilities/docs/architecture.md`,
  `AFD360_Utilities/DESIGN.md` (a Memory-surface section with the Messenger tokens), `CHANGELOG.md` (root),
  `AFD360_Utilities/AGENTS.md` (the Memory tab line)

- [ ] **Step 1:** Build `SideSheet`:
  - a right-side panel (`w-[min(28rem,92vw)]`) with a scrim;
  - Escape closes it, focus moves in and returns to the trigger;
  - the trigger has `aria-expanded`.
  Picking a statement fills the composer and closes the sheet. Delete what's now unused (`useWide`, the Wire drawer,
  `Kpis`).
- [ ] **Step 2:** Run `npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 3:** Verify live at 5174 in a new Playwright page:
  - On Nigel, at 1440×900, run the paycheck scenario: "earlier" line, New conversation, "today" line, yes. Check Steps
    shows `Service_Case_Context` + `Financial_Accounts_Context`, the approval and the update, the note, and the
    extraction step running then done within about 1–2 min.
  - Timeline shows two sessions with the break.
  - All calls has Sent/Received.
  - The Memory tab shows the new memory.
  - Repeat at 900 and 2560 width (no horizontal page scroll) and under the Midnight theme.
  - Julie shows the write block.
  - Switch customer mid-extraction and check that nothing resolves for the new customer.
  - Save screenshots to `/tmp`.
- [ ] **Step 4:** Write the impeccable surface brief:
  `impeccable surface-brief write web/src/agentMemory/AgentMemoryModule.tsx <body>`, with mode Operate, the Messenger
  world and seed `seed:4faba5928de8d1dc`.
- [ ] **Step 5:** Update the docs, then commit: `feat(afd360): Statements and Prompts sheets, docs for the Memory tab redesign`.
  Push the branch, open a PR against `feat/context-pack-scenarios`, and list Nigel's test records for cleanup.
