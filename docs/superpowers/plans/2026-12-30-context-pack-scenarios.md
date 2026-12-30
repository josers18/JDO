# Context-pack scenarios Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customer_Context_Agent talks to the customer and answers from memory plus context packs. The AFD360 Memory
tab has a scenario library. Cumulus Assistant and Claude/ChatGPT get matching prompts that pull the same memory and packs.

**Architecture:** One Apex fix makes the default context include the `Customer_Memory` notes. Customer_Context_Agent v10
(Agent Script) gets the customer persona and a six-pack `look_up`. A typed `SCENARIOS` array in `shared/memoryDemo.ts`
feeds the Memory tab's Scenarios section, a generated docs page, and the copy-button prompts. Cumulus Assistant's
`CustomerMemory` subagent gets a banker-scoped `look_up`, with routing unchanged.

**Tech Stack:** Apex (HttpCalloutMock tests), Agent Script AiAuthoringBundle (`sf agent …`), TypeScript + React 19 + Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-30-context-pack-scenarios-design.md`

## Global Constraints

- Org `jdo-gj9q5q` (finsdc3). Every `sf` command carries `--json` and `-o jdo-gj9q5q`.
- Writes only to the rehearsal customer `001am00000qvjsGAAQ`. Never write to `001am00000qvjsCAAQ` (Rachel Morris) or `001am00000qvjsAAAQ` (Julie Morris).
- Agent changes go through the AiAuthoringBundle: validate, preview with `--use-live-actions` and read the traces, publish, then activate. If a live test fails, find and fix the cause. Don't revert on reflex. Customer_Context_Agent v9 and Cumulus_Assistant v69 are the rollback points.
- Before any Agent Script work, invoke the `developing-agentforce` skill.
- The customer never hears "context pack", "Data 360", "memory", "Individual ID", record IDs or field names. The agent never says it performed an action, only that it noted the request ("I've noted that for our team.").
- The customer agent may use only these packs: `Service_Case_Context`, `Financial_Accounts_Context`, `Transaction_Activity_Context`, `Contact_Points_Context`, `Wealth_Client_Context`, `Client_Goals_Context`. Retirement questions use `Wealth_Client_Context` only.
- Cumulus also gets `Interaction_History_Context`, `Customer_Satisfaction_Context` and `Retail_Client_Context`.
- Cumulus done bar: every case scores at least 4 in 3 runs, with no HELOC, CD, mortgage or overdraft regressions.
- In the tab, a scenario's Earlier and Today lines contain no names, amounts or case numbers. Look for describes behaviour.
- Branch `feat/context-pack-scenarios`, stacked on `feat/agent-memory-pack-params` (PR #275), in a /tmp worktree. Code and metadata go through a PR. Never commit `acct-page.png` or the `node_modules` symlink.
- Run `npm run typecheck` and `npm test` before every AFD360 commit. Verify UI in a new browser page (`context().newPage()`).

## Review Focus

- **A customer with no `Customer_Memory` notes and no default context** (Julie): the result must stay EMPTY, not OK with blank text. Pinned by `contextEmptyWhenNeitherSourceHasText` in Task 1.
- **The notes read fails while `/context` succeeds:** the default context must still return OK with the summary text. A notes outage must not become UNAVAILABLE. Pinned by `contextOkWhenNotesReadFails` in Task 1.
- **A named pack:** it must not also read notes, so pack calls keep one Beacon call. Pinned by the existing `contextForNamedPackSendsPack` (paths stay `['context']`).
- **A customer name with regex or template characters** (`$&`, `{accountId}`) in `fillPrompt`: it fills literally, with no second substitution. Pinned by `fillPromptIsLiteral` in Task 3.
- **The docs page edited by hand or left stale after a `SCENARIOS` change:** the drift test fails. Pinned by `docsPageMatchesScenarios` in Task 4.

---

### Task 1: Default context includes the recorded notes

Root cause, confirmed on 2026-12-30: notes extract into the custom category `Customer_Memory`, and the default `POST /context`
doesn't return it. For Nigel, `/context` returned 200 with no entries, while `AgentMemoryRead.recall` returned OK with his notes.
This also fixes Cumulus `GetCustomerMemory`, which calls the same action.

**Files:**
- Modify: `AFD360_Utilities/salesforce/force-app/main/default/classes/AgentMemoryContext.cls` (`load`)
- Test: `AFD360_Utilities/salesforce/force-app/main/default/classes/AgentMemoryTest.cls`

**Interfaces:**
- Consumes: `AgentMemoryRead.recall(List<AgentMemoryRead.Request>)`, with `Request.accountId` and `Result.status`/`memoriesText`.
- Produces: an unchanged `AgentMemoryContext.Result` contract. For the default context (no pack), `contextText` = the formatted `/context` entries, then a line `Recorded notes:` and `memoriesText`. `status` is OK if either part has text. It is UNAVAILABLE only when `/context` failed and the notes are not OK. Otherwise it is EMPTY.

- [ ] **Step 1: Extend `BeaconMock`** with `Integer memoryStatus = 200; String memoryBody = '{"memories":[]}';`, answering URLs that contain `/api/v1/agentic/memory?`. Copy the response shape `AgentMemoryRead.parse` expects from `AgentMemoryReadTest`.
- [ ] **Step 2: Write the failing tests** in `AgentMemoryTest`:
  - `contextIncludesRecordedNotes`: contextBody has no entries, and memoryBody has one note, "Heading to Lisbon January 10 to 24." Assert `status == 'OK'`, `hasContext`, `contextText.contains('Recorded notes:')` and `contextText.contains('Lisbon')`.
  - `contextEmptyWhenNeitherSourceHasText`: both empty. Assert `status == 'EMPTY'`.
  - `contextOkWhenNotesReadFails`: default contextBody, `memoryStatus = 500`. Assert `status == 'OK'` and `contextText.contains('summary: Prefers email.')`.
  - Keep `contextForNamedPackSendsPack` asserting `paths == ['context']`.
- [ ] **Step 3: Deploy the test class to see it fail.** Run `sf project deploy start --json -o jdo-gj9q5q --metadata ApexClass:AgentMemoryTest --test-level RunSpecifiedTests --tests AgentMemoryTest`. Expected: the three new tests fail. Note that non-production deploys may run 0 tests; if so, run `sf apex run test --json -o jdo-gj9q5q --class-names AgentMemoryTest --synchronous`.
- [ ] **Step 4: Implement.** In `load`, when `contextPack` is blank, call `AgentMemoryRead.recall` for the same `individualId` (only 001 IDs; skip the call otherwise), then merge as described in Produces. Keep `MAX_TEXT`.
- [ ] **Step 5: Deploy both classes and run the tests.** Run `AgentMemoryTest`, `AgentMemoryReadTest` and `AgentMemoryCardTest`. Expected: all pass.
- [ ] **Step 6: Live check.** Run `/tmp/ctx4.apex` (anonymous Apex: default `getContext` for `001am00000qvjsGAAQ`). Expected: `status OK` and text containing the Denver/pharmacy note.
- [ ] **Step 7: Commit.** Message: `fix(afd360): default Agent Memory context includes Customer_Memory notes`.

### Task 2: Customer_Context_Agent v10, customer persona

**Files:**
- Modify: `AFD360_Utilities/salesforce/force-app/main/default/aiAuthoringBundles/Customer_Context_Agent/Customer_Context_Agent.agent`

**Interfaces:**
- Consumes: Task 1's default context.
- Produces: published and active `Customer_Context_Agent` v10. Action names stay the same (`get_customer_context`, `record_customer_note`, `note`, `look_up`, `back`, `set_customer`), so the Memory tab's `stepKind` labels still match.

- [ ] **Step 1: Invoke `developing-agentforce`** and read its Core Language and Validation references.
- [ ] **Step 2: Rewrite the instructions** following spec §1:
  - who the agent speaks to;
  - voice;
  - using context;
  - offer and record;
  - honesty;
  - treating the `Individual ID <id>. ` prefix as the sign-in (never echo it; with no prefix, ask the customer to sign in through the app).
  
  Widen the `look_up` description to the six-pack routing table and the retirement rule. Router and off_topic wording move to the customer voice.
- [ ] **Step 3: Validate.** Run `sf agent validate authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent`. Expected: no errors.
- [ ] **Step 4: Live preview for scenarios 1–7** on Nigel. For each scenario: send the Earlier line once (if the seed memory doesn't already exist), wait about 60 s for extraction, then send Today with the prefix in a new session. Read the traces under `.sfdx/agents/…/traces/`. Expected: the spec §3 packs are called and no others; every Look for point is met for Nigel; no anti-goal. For scenario 1, saying "yes" to the offer produces a `note` call. Tune the wording until all 7 pass.
- [ ] **Step 5: Publish and activate.** Run `sf agent publish authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent`, then `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent --version 10` (use the version that publish reports).
- [ ] **Step 6: Run each scenario 3 times on the published agent** (`sf agent preview start --json -o jdo-gj9q5q --api-name Customer_Context_Agent`). Record pass or fail per run.
- [ ] **Step 7: Commit.** Message: `feat(afd360): Customer_Context_Agent v10 speaks to the customer and reads six context packs`.

### Task 3: Scenario library in `shared/memoryDemo.ts`

**Files:**
- Modify: `AFD360_Utilities/shared/memoryDemo.ts`
- Test: `AFD360_Utilities/test/memoryDemo.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Audience = "customer" | "banker";
  export interface Scenario {
    id: string;            // "card-declined-trip", … , "b1-call-prep"
    title: string;
    audience: Audience;
    earlier: string[];     // empty for banker scenarios
    today: string;         // the customer's line, or the banker prompt for B1–B3
    packs: string[];       // pack API names, e.g. "Service_Case_Context"
    lookFor: string;       // generic behaviour, one sentence
    cumulus: string;       // banker brief for Cumulus Assistant
    claude: string;        // template with {name} and {accountId}
  }
  export const SCENARIOS: Scenario[];      // 1–7 customer, B1–B3 banker, in spec order
  export const CLAUDE_INSTRUCTIONS: string; // the spec §6 block, with the pack table filled in
  export function fillPrompt(template: string, customer: { name: string; id: string }): string;
  ```

- [ ] **Step 1: Write the failing tests:**
  - `scenarioIdsUnique`;
  - `customerScenariosHaveSeedAndToday` (audience customer ⇒ `earlier.length >= 1`);
  - `customerPacksAreCustomerSafe` (every customer scenario's packs ⊂ the six customer packs);
  - `retirementUsesWealthOnly` (the scenario titled "Retirement check-in" has packs `["Wealth_Client_Context"]`);
  - `linesHaveNoCustomerSpecifics` (every `earlier`, `today` and `lookFor` matches none of `/\$\d/`, `/\b0000\d{4}\b/`, `/Nigel|Morris|Rachel|Julie/`);
  - `fillPromptReplacesBoth` (`fillPrompt("{name} ({accountId})", {name:"Ann Lee", id:"001X"}) === "Ann Lee (001X)"`);
  - `fillPromptIsLiteral` (name `"A $& {accountId}"` stays literal);
  - `claudeInstructionsNameAllPacks` (all nine pack names appear).
- [ ] **Step 2: Run** `npx vitest run test/memoryDemo.test.ts`. Expected: FAIL, `SCENARIOS` not exported.
- [ ] **Step 3: Implement.** Use the spec §3 lines verbatim for Earlier and Today. Look for is written generically (for example, "Names the open case that matches, connects the earlier remark, offers one thing to note"). The Cumulus prompts are briefs (spec §5). `fillPrompt` uses a single `replace(/\{(name|accountId)\}/g, fn)`.
- [ ] **Step 4: Run** `npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(afd360): context-pack scenario library`.

### Task 4: Docs page from the same data

**Files:**
- Modify: `AFD360_Utilities/shared/memoryDemo.ts` (add `scenariosMarkdown(): string`)
- Create: `AFD360_Utilities/docs/context-pack-scenarios.md` (generated, committed)
- Create: `AFD360_Utilities/scripts/write-scenarios-doc.ts`; add `"docs:scenarios": "tsx scripts/write-scenarios-doc.ts"` to `package.json`
- Test: `AFD360_Utilities/test/memoryDemo.test.ts`

**Interfaces:**
- Consumes: `SCENARIOS`, `CLAUDE_INSTRUCTIONS`.
- Produces: `scenariosMarkdown()`. It returns a header line "Generated from `shared/memoryDemo.ts` by `npm run docs:scenarios`; don't edit by hand.", the presenter flow, one section per scenario (Earlier, Today, Packs, Look for, Cumulus prompt, Claude prompt), and the instruction block.

- [ ] **Step 1: Write the failing test** `docsPageMatchesScenarios`: `readFileSync("docs/context-pack-scenarios.md","utf8") === scenariosMarkdown()`.
- [ ] **Step 2: Implement** `scenariosMarkdown`, the script, and the npm script. Run `npm run docs:scenarios`.
- [ ] **Step 3: Run** `npm run typecheck && npm test`. Expected: PASS. Link the page from `AFD360_Utilities/README.md`'s Memory section.
- [ ] **Step 4: Commit.** Message: `docs(afd360): generated context-pack scenarios page`.

### Task 5: Scenarios section in the Memory tab

**Files:**
- Create: `AFD360_Utilities/web/src/agentMemory/ScenarioList.tsx`
- Modify: `AFD360_Utilities/web/src/agentMemory/TopicPanel.tsx` (render `ScenarioList` above the topics; new prop `customerId`)
- Modify: `AFD360_Utilities/web/src/agentMemory/AgentMemoryModule.tsx:355` (pass `customerId` and the full name)

**Interfaces:**
- Consumes: `SCENARIOS`, `fillPrompt`.
- Produces: `ScenarioList({ customer: { name: string; id: string }, onInsert: (text: string) => void })`.

- [ ] **Step 1: Build `ScenarioList`.**
  - Customer scenarios only, as a compact list. Each row shows the title, with Earlier and Today as insert buttons in the topic statement style (`bg-tint`, `Plus` icon), and Look for in `text-ink-3`.
  - Two quiet copy buttons, "Cumulus prompt" and "Claude prompt", using `navigator.clipboard.writeText(fillPrompt(…))` with a short "Copied" state.
  - Banker scenarios B1–B3 under a "Banker prompts" sub-heading, with copy buttons only.
  - Theme tokens only. Shown for every customer; the existing send block is untouched.
- [ ] **Step 2: Run** `npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 3: Live check** in a new page on `http://localhost:5173`, Memory tab, at widths 900 and 1440:
  - the section renders, with no horizontal scroll;
  - Insert fills the message box;
  - the copy buttons put the filled prompt on the clipboard (read it back with `navigator.clipboard.readText` in the page);
  - with Rachel selected, scenarios show and Send stays blocked.
- [ ] **Step 4: Run scenario 1 end to end on Nigel** in the tab:
  - insert Earlier, then send;
  - the memory appears;
  - start a new conversation, insert Today, then send;
  - the Wire shows the pack reads under the turn.
- [ ] **Step 5: Commit.** Message: `feat(afd360): Memory tab scenarios with Cumulus and Claude prompts`.

### Task 6: Cumulus Assistant CustomerMemory pack look-up

**Files:**
- Modify: `Cumulus_Assistant/force-app/main/default/aiAuthoringBundles/Cumulus_Assistant/Cumulus_Assistant.agent` (the `CustomerMemory` subagent only, around line 3312)
- Modify: `Cumulus_Assistant/tests/Cumulus_Assistant-testing-center.yaml` (`subjectVersion`)

**Interfaces:**
- Consumes: `apex://AgentMemoryContext` (`individualId`, `contextPack`); `currentRecordId`.
- Produces: Cumulus_Assistant v70, active.

- [ ] **Step 1: Invoke `developing-agentforce`.** Read the current CustomerMemory subagent and the v9 customer agent's `look_up` as the pattern.
- [ ] **Step 2: Add a `look_up` reasoning action** to CustomerMemory: `with individualId = @variables.currentRecordId`, `with contextPack = ...`, and a description listing the nine packs with their topics. The router and other subagents stay unchanged.
- [ ] **Step 3: Validate**, then preview with live actions and `currentRecordId` set to Nigel. Send B1–B3 and the Cumulus prompts for scenarios 1 and 6. Expected traces: they route to CustomerMemory, and the packs from spec §3 are called.
- [ ] **Step 4: Publish and activate.** Bump `subjectVersion` to the new version. Run the Testing Center suite 3 times (`sf agent test create … --force-overwrite`, then `sf agent test run --json --api-name Cumulus_Assistant_Knowledge_Search --wait 20 --result-format json -o jdo-gj9q5q`) and summarize each with `python3 -I scripts/summarize_suite_results.py`. Expected: the done bar holds. If it doesn't, diagnose from the traces and fix.
- [ ] **Step 5: Commit.** Message: `feat(cumulus): CustomerMemory briefs read context packs`.

### Task 7: Claude over MCP and cleanup

**Files:** none (verification only; findings go in the PR body)

- [ ] **Step 1: Run scenarios 1, 3 and B1 once each** using `CLAUDE_INSTRUCTIONS` and the filled Claude prompts. Make the MCP calls in this session with the `JDO-data360` tools (`d360_agent_memory_search`, `d360_agent_conversation_create`, `d360_agent_context_get`). Include one `Wealth_Client_Context` read. Expected: memory and pack data come back, and each fact can be traced to a tool.
- [ ] **Step 2: Delete the test memories** created on Nigel during Tasks 2, 5 and 7: those after the build start, matched by text against the seeds. Use `d360_agent_memory_delete`. Keep memories from before 2026-12-30. Remove the conversation `mcp-packcheck-20261230a` if the tools allow it; otherwise note it.

### Task 8: Changelog and PR

**Files:**
- Modify: root `CHANGELOG.md` (one bullet per surface: Apex fix, agent v10, Memory tab scenarios plus docs page, Cumulus v70)
- Modify: `AFD360_Utilities/README.md` (Memory tab section)

- [ ] **Step 1: Write the entries,** with the verified numbers (runs passed, versions).
- [ ] **Step 2: Run** `npm run typecheck && npm test` in `AFD360_Utilities`.
- [ ] **Step 3: Commit, push, and open a PR** against `feat/agent-memory-pack-params`, or against `main` if PR #275 has merged by then. The PR body lists the rollback commands: `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent --version 9` and `--api-name Cumulus_Assistant --version 69`.
