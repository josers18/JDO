# Memory tab side bars, KPIs, greeting start and reset: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the Memory tab, Steps stays in place and All calls, Memory, Statements and Prompts open beside it as one
side bar at a time. The KPI tiles come back on All calls. A conversation starts blank, then the agent greets the
customer by name; Start over resets everything.

**Architecture:**
- Pure logic goes in `shared/`, with tests: session variables, greeting detection, KPIs that skip the greeting, and
  shown turn numbers.
- The server's start-session call passes the variables it is given.
- In `web/src/agentMemory/`, `AgentMemoryModule` owns the conversation lifecycle (`start`, `newConversation`,
  `startOver`) and a single `panel` state that replaces `tab` and `sheet`.

**Tech stack:** Express 5 + TS, React 19 + Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-memory-tab-sidebars-design.md`

**Branch:** `feat/memory-tab-sidebars`, off `feat/memory-greeting-v16`, in the `/tmp/afd-greeting` worktree. The work
needs v16 and `shared/orgLink.ts`.

## Global constraints

- The greeting text is exactly `[conversation started]`. The variables are `individual_id` (the customer's ID) and
  `customer_first_name`, both `type: "Text"`.
- The greeting turn shows as "Conversation started" in Steps and All calls. It never appears as a Timeline column or
  in the Turns KPI.
- Exactly one side bar is open at a time: `"calls" | "memory" | "statements" | "prompts" | null`. It is remembered in
  localStorage under `afd360.memory.panel`.
- Below 1400 px the side bar slides over. Layout stays within 900–2560 px with no horizontal scroll.
- Nothing starts a session unless a button is pressed: Start conversation, New conversation or Start over.
- Colors come from theme tokens inside `.memory-look`. Comments are one terse line on *why*.
- Run `npm run typecheck` and `npm test` before every commit.

## Review focus

1. **Greeting turn fails** (an error or no reply). The chat shows the error and the composer stays usable on the live
   session. No phantom "Conversation started" group appears without a stream.
2. **Start over or a customer pick while the greeting is streaming.** The stale reply is dropped, using the epoch, and
   the old session is ended.
3. **New conversation pressed twice quickly.** The guard `draft || starting` stops a second session.
4. **Reload with a side bar remembered.** The side bar reopens. An unknown stored value falls back to `null`.
5. **History from before v16** (no greeting turn, prefixed first message). It still renders: `stripLead` stays, and a
   null `greetingTurn` means no turns are shifted.

---

### Task 1: Session variables from the Memory tab to the Agent API

**Files:**
- Modify: `shared/memoryDemo.ts` (next to `firstMessage`); `shared/types.ts:148` (`CreateConversationInput`);
  `server/agentApi.ts:31` (`startSession`); `server/routes.ts:95-124` (`openSession`, `POST /conversations`);
  `web/src/api.ts:48` (`createConversation`)
- Test: `test/memoryDemo.test.ts`

**Interfaces:**
- Produces:
  - `export type SessionVariable = { name: string; type: "Text"; value: string }` in `shared/types.ts`;
  - `CreateConversationInput.variables?: SessionVariable[]`;
  - `export function sessionVariables(c: { id: string; name: string }): SessionVariable[]` in `shared/memoryDemo.ts`;
  - `export const GREETING = "[conversation started]"` in `shared/memoryDemo.ts`.

- [ ] Step 1: Write the failing test `describe("session variables")` in `test/memoryDemo.test.ts`.
  - `sessionVariables({ id: "001am00000qvjsGAAQ", name: "Nigel E Morris" })` equals
    `[{ name: "individual_id", type: "Text", value: "001am00000qvjsGAAQ" }, { name: "customer_first_name", type: "Text", value: "Nigel" }]`.
  - With the name `"  "`, `customer_first_name` is `""`.
- [ ] Step 2: Run `npx vitest run test/memoryDemo.test.ts`.
  Expected: FAIL, `sessionVariables` is not exported.
- [ ] Step 3: Implement `sessionVariables` and `GREETING`.
  - `startSession(orgId, agentId, bypassUser, wire, variables: SessionVariable[] = [])` adds `variables` to the body only
    when the list is non-empty.
  - `openSession(c, turn, variables?)` passes them through.
  - `POST /conversations` keeps only well-formed entries: `name` and `value` are strings and `type === "Text"`.
  - `createConversation` accepts `variables?`.
  - Update the comment above `firstMessage`: the customer now arrives in the session variables, and the prefix is the
    fallback for older history.
- [ ] Step 4: Run `npx vitest run test/memoryDemo.test.ts && npm run typecheck`.
  Expected: PASS, no type errors.
- [ ] Step 5: Commit `feat(afd360): pass the customer to the agent at session start`.

### Task 2: The greeting turn in stories, Timeline and turn labels

**Files:**
- Modify: `shared/memoryDemo.ts`, `shared/memoryStory.ts` (`TurnStory`, `turnStories`),
  `shared/memoryTimeline.ts` (`timelineColumns`, `TimelineColumn`)
- Test: `test/memoryStory.test.ts`, `test/memoryTimeline.test.ts`, `test/memoryDemo.test.ts`

**Interfaces:**
- Consumes: `GREETING` (Task 1).
- Produces:
  - `export function greetingTurn(messages: Message[]): number | null`: the turn of the first user message whose
    `stripLead` text, trimmed, equals `GREETING`.
  - `export function shownTurn(turn: number, greeting: number | null): number`: `turn - 1` when
    `greeting !== null && turn > greeting`, otherwise `turn`.
  - `TurnStory.greeting: boolean`.
  - `TimelineColumn.shown: number`, the turn number to display.

- [ ] Step 1: Write failing tests.
  - `greetingTurn`: user turn 1 `"[conversation started]"` plus user turn 2 `"Hi"` gives `1`; no greeting gives `null`.
  - `shownTurn(3, 1) === 2`, `shownTurn(1, 1) === 1`, `shownTurn(3, null) === 3`.
  - `turnStories` marks the greeting turn `greeting: true` and turn 2 `greeting: false`.
  - `timelineColumns` on a session with a greeting turn plus one customer turn gives one column, with
    `turn: 2, shown: 1, newConversation: false`. That column's `calls` includes the greeting turn's calls and the setup
    calls.
  - A second session's first non-greeting column has `newConversation: true`.
- [ ] Step 2: Run `npx vitest run test/memoryStory.test.ts test/memoryTimeline.test.ts test/memoryDemo.test.ts`.
  Expected: FAIL.
- [ ] Step 3: Implement.
  - `turnStories` sets `greeting` from `greetingTurn(messages) === turn`.
  - `timelineColumns` filters out greeting stories before mapping. It folds the turn-0 calls and the greeting turn's
    calls into the first remaining column, and sets `shown` from `shownTurn`.
  - `TimelineView` shows `Turn {c.shown}`; `onCalls` keeps the raw `c.turn`.
  - `guideProgress` is unaffected: the greeting text matches no scenario line.
- [ ] Step 4: Re-run the Step 2 command, then `npm run typecheck`.
  Expected: PASS.
- [ ] Step 5: Commit `feat(afd360): treat the greeting as a start, not a turn`.

### Task 3: KPI tiles back at the top of All calls

**Files:**
- Modify: `shared/memoryDemo.ts`, `web/src/agentMemory/MemoryWire.tsx`
- Test: `test/memoryDemo.test.ts`

**Interfaces:**
- Consumes: `greetingTurn`, `shownTurn` (Task 2).
- Produces:
  - `export interface WireKpis { turns; calls; contextReads; memoryWrites; avgReplyMs: number | null; tokens; tokenTurns }`;
  - `export function wireKpis(wire: WireEntry[], tokensOf: (traceId: string) => number | undefined, greeting: number | null = null): WireKpis`;
  - `MemoryWire` takes a new prop `greetingTurn: number | null`.

- [ ] Step 1: Restore the three removed tests from `git show 582802ba6 -- test/memoryDemo.test.ts`, with their exact
  fixtures and expectations:
  - `{turns:2, calls:3, contextReads:2, memoryWrites:1, avgReplyMs:6000}`;
  - `{tokens:1200, tokenTurns:1}`;
  - the approved turn;
  - the empty wire.
  
  Add one more: with `greeting` set to the first stream's turn, `turns` is 1, `avgReplyMs` averages only the other
  stream, and `calls` still counts every entry.
- [ ] Step 2: Run `npx vitest run test/memoryDemo.test.ts`.
  Expected: FAIL, `wireKpis` is not exported.
- [ ] Step 3: Restore `wireKpis` from `582802ba6^`. The greeting stream is left out of turns, replies and tokens.
- [ ] Step 4: Restore the `Kpis` component from `582802ba6^:AFD360_Utilities/web/src/agentMemory/MemoryWire.tsx`.
  - It renders above the turn groups when `wire.length > 0`.
  - The greeting group's header reads "Conversation started" with no quote. Other groups read
    `Turn {shownTurn(g.turn, greetingTurn)}`.
- [ ] Step 5: Run `npx vitest run test/memoryDemo.test.ts && npm run typecheck`.
  Expected: PASS.
- [ ] Step 6: Commit `feat(afd360): KPI tiles back on All calls`.

### Task 4: One side bar beside a stationary Steps column

**Files:**
- Create: `web/src/agentMemory/SidePanel.tsx`
- Delete: `web/src/agentMemory/SideSheet.tsx` (its only user moves to `SidePanel`)
- Modify: `BehindTheScenes.tsx` (becomes the Steps column: header with "All calls N" and "Memory N" toggles, no
  tablist), `MemoryTopBar.tsx` (Statements and Prompts toggle the panel; `aria-pressed` replaces
  `aria-haspopup="dialog"`), `AgentMemoryModule.tsx`

**Interfaces:**
- Produces:
  - `export type MemoryPanel = "calls" | "memory" | "statements" | "prompts"` (replaces `MemoryTab`);
  - module state `panel: MemoryPanel | null`, stored under `afd360.memory.panel`;
  - `SidePanel({ title, onClose, children })`.

- [ ] Step 1: Write `SidePanel`.
  - At 1400 px and wider, it is a grid column: `rounded-[24px] bg-surface shadow-[var(--shadow-soft)]`, with a header,
    a close button and a scrolling body.
  - Below 1400 px it is `fixed inset-y-0 right-0 z-40 w-[min(30rem,92vw)]` with `shadow-[var(--shadow-lift)]`. It has
    no scrim and no focus trap, so the composer stays usable.
  - Escape closes it.
- [ ] Step 2: Wire the layout.
  - Live grid: `grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[432px_minmax(0,1fr)]`. When the panel is open, add
    `min-[1400px]:grid-cols-[380px_minmax(0,1fr)_minmax(0,1fr)]` and
    `2xl:grid-cols-[432px_minmax(0,1fr)_minmax(0,1fr)]`.
  - Statements and Prompts render `TopicPanel` and `ScenarioList` inside `SidePanel`.
  - `insert(text)` sets the input and switches to Live, but no longer closes the panel.
  - Timeline's `openCalls` sets `panel = "calls"`.
  - The `UsageWatch` keepalive runs whenever the panel isn't `"calls"`.
  - Remove `tab`, `TAB_KEY`, `sheet` and `closeSheet`.
- [ ] Step 3: Run `npm run typecheck && npm test`.
  Expected: PASS.
- [ ] Step 4: Commit `feat(afd360): Memory tab side bar beside Steps`.

### Task 5: Scenario guide inside Steps, starting empty

**Files:**
- Modify: `GuideBar.tsx` (a card, `scenario: Scenario | null`, select with a "Pick a scenario" empty option),
  `StepsTab.tsx` (render the guide on top; greeting story heading "Conversation started"; new empty copy),
  `CustomerWidget.tsx` (remove the `suggestion` prop and chip; the empty state is Task 6's button),
  `AgentMemoryModule.tsx` (`scenarioId: string | null`, initially `null`; remove `suggestion`)

- [ ] Step 1: Implement.
  - The `GuideBar` card shows the select. The `<ol>` checklist renders only when `scenario` is set.
  - `StepsTab` gets a `guide: React.ReactNode` prop, rendered above the stories and above the empty text.
  - A greeting story's `<h3>` reads "Conversation started", not a quote.
  - Empty text: "Start the conversation to see each turn's steps: what the agent read, did and saved."
- [ ] Step 2: Run `npm run typecheck && npm test`.
  Expected: PASS.
- [ ] Step 3: Commit `feat(afd360): scenario guide in the Steps column`.

### Task 6: Start conversation, New conversation, Start over

**Files:**
- Modify: `AgentMemoryModule.tsx`, `CustomerWidget.tsx`, `MemoryTopBar.tsx`

**Interfaces:**
- Consumes: `sessionVariables`, `GREETING` (Task 1); `greetingTurn` (Task 2).
- Produces:
  - module functions `start(mine: number)`, `newConversation()` and `startOver()`;
  - `CustomerWidget` props `onStart?: () => void` and `starting: boolean`;
  - `MemoryTopBar` prop `onStartOver: () => void` and `canStartOver: boolean`.

- [ ] Step 1: Implement `start(mine)`.
  - The `known` / `memConv` setup moves here from `send`.
  - It calls `api.createConversation({ ..., bypassUser: false, variables: sessionVariables(customer) })`, appends to
    `convs`, then calls `runTurn(id, { kind: "text", text: GREETING }, mine)`.
  - A `starting` flag covers the create call. The epoch check after the create drops stale starts.
- [ ] Step 2: Update the rest of the lifecycle.
  - `send()` only sends on the live conversation, with no prefix.
  - `canSend` requires `live`.
  - Remove `parked`.
  - `newConversation()` ends the live session, keeps it, and then calls `start(epoch.current)`.
  - `startOver()` calls `await reset(customer, category, last?.conv ?? null)`, then `start(epoch.current)`.
  - `pick` and `changeCategory` keep calling `reset` only.
- [ ] Step 3: Update the thread and buttons.
  - The thread hides user messages whose turn is `greetingTurn(messages)`.
  - `CustomerWidget` shows a centered primary **Start conversation** button (spinner while `starting`) when there is no
    live conversation, no draft and `onStart` is set.
  - The top bar gets **Start over** (`RotateCcw` icon) next to New conversation, disabled when busy, starting, or there
    are no conversations.
  - Footnote stays.
- [ ] Step 4: Run `npm run typecheck && npm test`.
  Expected: PASS.
- [ ] Step 5: Commit `feat(afd360): start, restart and greet on the Memory tab`.

### Task 7: Docs and live check

**Files:**
- Modify: `AGENTS.md` (Agent Memory paragraph: side bar, greeting start), `docs/architecture.md` (the Memory tab
  section), `README.md` (Memory feature bullet), `../CHANGELOG.md` (one Added bullet)

- [ ] Step 1: Update the docs to match the shipped behavior, in the existing terse style.
- [ ] Step 2: Run the branch app on spare ports with `AFD_API_PORT`/`vite.branch.local.ts` as earlier branches did, or
  restart 5173 on the branch. Check it live in a new Playwright page against finsdc3 on Nigel:
  - blank chat with Start conversation;
  - the greeting "Hi Nigel, welcome to Cumulus Bank…" as the first bubble;
  - the Start session body in All calls carries both variables;
  - a "Conversation started" group in Steps and All calls;
  - a travel or paycheck line inserted from Statements with the side bar staying open;
  - the reply's case link opens on My Domain;
  - Turns KPI = 1 after one customer turn;
  - Timeline shows one column, Turn 1;
  - New conversation greets again, and Timeline shows the second conversation;
  - Start over clears everything and greets;
  - picking Julie shows the Start conversation button;
  - at 1280 px the side bar slides over, at 1600 px it is a third column, and there is no horizontal scroll at 900 px.
- [ ] Step 3: Commit `docs(afd360): Memory tab side bars and greeting start`.
