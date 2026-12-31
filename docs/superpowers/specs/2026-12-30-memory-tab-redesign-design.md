# Memory tab redesign: Live view, Timeline toggle, Messenger look

Date: 2026-12-30. Surface: AFD360_Utilities, Memory tab (`AFD360_Utilities/web/src/agentMemory/`). Mode: Operate.
Builds on the code in PR #276 (`feat/context-pack-scenarios`), which holds the latest Memory tab.

## Intent

The Memory tab is shown live on screen-shares to prove one loop:

1. The customer says something.
2. Customer_Context_Agent reads their context (Context Packs, memories).
3. It acts after a visible yes, and saves a note to Agent Memory.
4. About a minute later, Agent Memory turns that note into a memory.
5. In a new conversation, the agent recalls that memory.

Today the tab shows all of that, but as an operator console:

- a header card;
- a 19rem statement panel with 15 topic pills;
- a chat column;
- a docked Wire aside with six KPI tiles;
- a memory grid at the bottom.

The audience can't tell what matters or what happened in which order. The user rejected three rearrangements of
those parts as "the same as current". They want something "more modern, intuitive, easy to understand what is going
on", "app-like, like Linear or Intercom's messenger: clean, lighter, softer depth", with the swimlane as an optional
view.

Audience: **both equally**. The audience follows the story, and the operator tools stay one click away.

## Goals

- A viewer who has never seen the tab can say what the customer saw, what the agent did behind the scenes, and when the
  memory appeared, without the presenter explaining the layout.
- The full loop is visible on one screen, including the roughly one-minute wait for extraction.
- The Wire stays truthful and reachable: every call, status and duration, plus Sent/Received.
- The Messenger look: a light, soft-depth, rounded, app-like surface.

## Non-goals

- No change to the server routes, Beacon calls, polling cadence or the scenario library content. The one agent
  change is the context-action split under "Agent change".
- No change to other tabs or to the shared rail. The rail keeps the app theme, including the gold logo.
- No mobile layout. The range stays 900–2560 px.

## Anti-goals (failure even if it works)

- It still reads as a console: tiles, nested cards, a wall of pills, a chat crammed between panels.
- Raw calls disappear, or a step claims a status or timing the wire doesn't hold.
- The approval stops being visible, or something changes in the org without it.
- Nigel-only behavior. Every feature works for whichever customer is selected. Julie and Rachel get the same UI,
  with writes blocked as today.

## Constraints

- AGENTS.md:
  - Wire visibility (what was sent, what came back, how long);
  - nothing changes in the org without a visible approval;
  - 900–2560 px with no horizontal scroll;
  - logic in `shared/` as pure tested functions, components thin;
  - one-line *why* comments.
- Impeccable craft floor (Operate mode):
  - no eyebrows, no nested cards, no hero metrics;
  - icons from one set with one stroke weight (the app uses `lucide-react`);
  - mono only for data such as IDs, JSON and timings;
  - contrast ≥ 4.5:1;
  - one authored motion moment.
- **What the stream holds.** The agent's steps are `ProgressIndicator` events inside one streamed `Send message` call
  (`shared/turnStats.ts`). Each step has a label, a start and a duration on Salesforce's clock, but no HTTP status
  and no request or response of its own. Separate HTTP calls with their own Sent/Received are:
  - the turn's `Send message`;
  - Start/End session;
  - usage lookups;
  - the Agent Memory (Beacon) reads.

  Checked on a recorded Customer_Context_Agent turn, the stream holds only:
  - progress labels ("Loading customer context...", "Updating your case...", "Recording the note...");
  - the `Confirm` payload with the action inputs (for example `caseNumber` and `details`);
  - the reply text.

  It doesn't say which Context Pack was read, what an action returned, or the text of the note.

## Approaches considered

1. **Rearrange the current parts** (three mockups: ledger, stage, swimlane-first). Rejected by the user as the same
   console in a different order.
2. **One swimlane board as the main view.** Kept, but as the optional **Timeline** view. As the main view it reads
   like a diagram rather than a live conversation.
3. **Live view + Timeline toggle.** Chosen. The main view pairs what the customer sees with a plain-language
   "Behind the scenes" story. Timeline is one click away.

Looks, mocked side by side on the chosen layout (`compare-looks.html`):

- A, Linear: dense, crisp, hairlines.
- **B, Messenger: rounded, airy, soft shadows. Chosen**, with the blue darkened.
- C, Soft Navy: a tinted, quieter variant of the current look.

## What the user decided

### Layout: Live view (main)

Reference: `AFD360_Utilities/.impeccable/mocks/decision/live-view.html?look=messenger`.

- **Top bar**, in one row:
  - customer avatar (initials) with the customer picker (today's `CustomerSearch`) and the mono ID;
  - agent name with a live dot;
  - a **Live | Timeline** segmented control;
  - quiet buttons: **Statements**, **Prompts**, **New conversation**.
- **Guide bar:** a scenario picker plus a short checklist for the chosen scenario: what the customer said earlier,
  what to say today in a new conversation, and what to look for. This replaces the 15 topic pills.
- **Left: the customer widget**, titled with the bank name and "What {customer} sees":
  - customer messages as right-aligned bubbles; agent replies as left bubbles;
  - the approval card in the conversation;
  - suggestion chips;
  - the composer ("Say something as {customer}") with a round send button.
- **Right: "Behind the scenes"**: a heading, a one-line mono summary (`N turns · N calls · N tokens`), and tabs
  **Steps | All calls | Memory N**.

### Steps tab

A vertical spine of steps, grouped by turn under the customer's quote. Each step has:

- a round marker;
- a title and one line of explanation;
- right-aligned mono facts;
- a chevron that opens its raw data.

The steps cover:

- remembered or read context;
- found or checked records;
- asked before changing anything (the approval);
- the action carried out;
- saved a note to Agent Memory;
- **"Turning the note into a memory"**, a running step with elapsed time and a progress bar while polling. It completes
  when the new memory arrives.

**Steps show real data only.** The user chose to make the agent report more (see "Agent change") rather than invent
detail. Where each part of a step comes from:

- **Title:** the progress label in past tense ("Checked your open cases", "Updated your case"), using
  `actionLabel`-style maps in `shared/memoryDemo.ts`. A context step also names its pack in mono
  (`Service_Case_Context`), mapped from its progress message.
- **Approval step:** "Asked before changing anything", with the `Confirm` inputs (case number, new details) and the
  customer's answer.
- **Facts:** the step's duration on Salesforce's clock. Only real HTTP calls show a status: the turn's
  `Send message` row at the head of the turn, and the Agent Memory reads.
- **Chevron:** opens that step's raw stream events. On an HTTP row it opens Sent/Received.
- **Memories:** a recalled or new memory appears inline only where a Beacon read returned it, never guessed from the
  reply text.

### All calls tab

The full raw Wire for the conversation: every call, grouped by turn, with status, duration and Sent/Received. This
replaces the docked Wire aside and its KPI tiles. Per-turn Wire details (trace and plan IDs, usage) stay reachable here.

### Memory tab

All memories for the customer:

- category, confidence, IDs and raw JSON;
- new ones marked;
- the category input, refresh and "more" paging from `MemoryCards`.

Memories also appear **inline**: in Steps when one is recalled or saved, and as the result of the extraction step.

### Timeline view (toggle)

Reference: `timeline-view.html?look=messenger`.

- A board with one column per turn and a dashed break where a new conversation started.
- Lanes: **Customer**, **Agent** (including the approval outcome), **Salesforce** (reads and changes), **Agent
  Memory** (note saved, "Became a memory N s later", recalled), and **Wire** (calls per turn, opening All calls).
- **History (user's answer): this session.** The tab keeps every conversation with the selected customer until the
  page reloads or the customer changes. New conversation starts a new one and leaves the old one in Timeline. This
  replaces today's `reset()`, which throws the previous conversation away. Nothing is saved to disk.

### Behind a click

- **Statements:** today's topic statements and the scenario cards.
- **Prompts:** the Banker and Claude/ChatGPT prompts from `ScenarioList`, with their copy buttons.

### Look: Messenger, scoped to the Memory tab

The Memory tab gets its own token set. It stays **light under every theme**, dark ones included (user's answer);
only the rail follows the app theme. Values come from `looks.css` (`html[data-look=messenger]`):

| Token | Value | Token | Value |
|---|---|---|---|
| ground | `#F3F4F8` | sent | `#EEF2FF` |
| surface | `#FFFFFF` | sent-line | `#D5E0FF` |
| line | `#ECEDF2` | sent-ink | `#1F3A9E` |
| ink | `#1A1D29` | sent-chip | `#E3EAFF` |
| ink-2 | `#474B5C` | recv | `#FFF5E0` |
| ink-3 | `#676B7D` | recv-line | `#F5E3B8` |
| action | `#2445B5` (darkened from `#2F55D4`) | recv-ink | `#7A5200` |
| action-ink | `#FFFFFF` | ok | `#1E7A50` |
| live | `#F2B33D` | | |

Shape and depth:

- DM Sans for UI text, JetBrains Mono for data.
- Pill segmented controls and buttons.
- Widget and story panels: radius 24, shadow `0 1px 2px rgba(26,29,41,.04), 0 16px 48px rgba(26,29,41,.10)` (story
  panel: `…, 0 10px 36px rgba(26,29,41,.06)`).
- Bubbles: radius 20 with a 6 px tail corner; customer bubble on `action`, agent bubble on `tint`.
- Step markers: soft green; the running marker on `recv`.

### Agent change (user's answer: the agent reports more)

Each action's `progress_indicator_message` is fixed in `Customer_Context_Agent.agent`, and today one
`get_customer_context` / `look_up` action serves every pack. To show which pack was read:

- Split the pack lookup into **one action per customer pack**, as was done for the five request actions. Each
  action has its own progress message.
- A customer channel shows progress messages, and the persona forbids internal words. So the messages use customer
  words, and `shared/memoryDemo.ts` maps each one back to its pack name for the tab. For example, "Checking your open
  cases..." maps to `Service_Case_Context` and "Checking your recent transactions..." maps to
  `Transaction_Activity_Context`.
- The packs are the six customer packs in `CONTEXT_PACKS`. Banker packs stay off this agent.
- Follow the developing-agentforce flow:
  - update the agent spec and get it approved;
  - validate and preview on Nigel with live actions;
  - publish and activate **v15** only after explicit approval. The rollback is v14.

## Calls I made (check these)

The user hasn't confirmed these; each one is my call.

- **Guide bar:**
  - The scenario picker lists the customer scenarios only. Banker scenarios live under **Prompts**.
  - Picking a scenario shows its checklist and offers its next line as a suggestion chip in the widget. Nothing is
    sent until Send, as today.
  - "Earlier" ticks when a sent message matches one of the scenario's `earlier` lines. "Today" ticks when its
    `today` line is sent in a later conversation of this session. "Look for" never ticks, because it's a judgement.
- **Statements** is one side sheet with the topic tabs (`TOPICS`). **Prompts** is a second side sheet with the
  scenario cards and their copy buttons. Neither one is a modal.
- **Widget header:**
  - "Cumulus Bank" is a constant in `shared/memoryDemo.ts`, because the demo bank is Cumulus.
  - The subtitle is "What {first name} sees".
- **Summary line:**
  - turns = streamed turns;
  - calls = all Wire rows, matching the All calls count;
  - tokens = the usage that has landed, with "tokens pending" until every turn's usage is in.
- **All calls** reuses `MemoryWire`'s grouping (`groupWire`), row descriptions (`describeWire`) and per-turn usage,
  restyled. The KPI tiles go.
- **Extraction pairing:** the first new memory (from `newMemoryIds`) after a turn that recorded a note completes
  that turn's running step.
  - Polling stays at 10 s.
  - It stops when the conversation or customer changes.
  - After 5 minutes the step shows "Still no memory" with a Refresh button. Today it watches forever.
- **Approval:** it stays in the widget's conversation, through today's `ApprovalCard`/`ConfirmDecision`, restyled
  by the scoped tokens. Its outcome is also a step in Behind the scenes and an Agent-lane card in Timeline.
- **Bubbles:**
  - New wrappers (radius 20, tail corner) render today's `MessageView` parts inside them.
  - `AgentCard` and `ApprovalCard` get their look from the scoped tokens only.
  - Add any token the scoped set lacks, such as `live` and `recv-line`.
- **Fonts:** DM Sans and JetBrains Mono are self-hosted through `@fontsource-variable`, not the Google CDN, so the
  tab works offline.
- **900–1279 px:**
  - The widget narrows to 360 px, and Behind the scenes stays beside it.
  - Timeline's board scrolls sideways inside its own container. The page itself never scrolls horizontally.
- **Timeline lanes:**
  - The Salesforce lane comes from step kinds (`read`, `action`).
  - The Wire lane opens All calls scrolled to that turn.
- **Persistence:** Live/Timeline and the active tab are kept in localStorage, like the selected customer. The
  defaults are Live and Steps.
- **Julie and Rachel:** they get the same UI. Today's `writeBlock` notice sits above the composer.

## What's left to the builder

- Component split and file names under `web/src/agentMemory/`.
- How the Memory-scoped tokens are applied. They must override the theme variables only inside the Memory tab's
  subtree, so existing Tailwind classes keep working.
- The single motion moment. The mock suggests the extraction step completing into the new memory.
- Loading, empty and error states, in the tab's tone and plain language.

## Mockups

`AFD360_Utilities/.impeccable/mocks/decision/`:

- `live-view.html`, `timeline-view.html` and `looks.css`; add `?look=messenger` to each page.
- `compare-looks.html` shows all looks side by side.

The mocks set the layout and look, not the data. Where they show content the stream doesn't hold, this doc wins:
the per-step `200`, the quoted pay dates, and the note text before extraction.
