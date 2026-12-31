# Suggested Scenarios Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Memory tab's fixed scenario library with scenarios a Flex prompt template writes from the selected customer's own memories and context packs, on a Suggest scenarios click.

**Architecture:** A pure shared module builds the corpus, parses the template's JSON and runs the evidence check. A server route reads memories and all 9 packs through the existing `beacon` client, calls the prompt-template generations resource through `sfJson`, checks, saves one JSON file per org and customer, and returns the set with its Wire. The Prompts side bar and Steps picker render the saved set.

**Tech Stack:** TypeScript, Express, React + Tailwind, vitest, Salesforce `GenAiPromptTemplate` metadata (Flex, Claude Sonnet 4.6).

**Spec:** `docs/superpowers/specs/2026-12-31-suggested-scenarios-design.md`

## Global Constraints

- Org finsdc3: every `sf` call passes `-o jdo-gj9q5q --json`.
- Model: `sfdc_ai__DefaultBedrockAnthropicClaude46Sonnet`; template type `einstein_gpt__flex`; input `primitive://String`.
- Customer packs: `Service_Case_Context`, `Financial_Accounts_Context`, `Transaction_Activity_Context`, `Contact_Points_Context`, `Wealth_Client_Context`, `Client_Goals_Context`. Banker packs: `Interaction_History_Context`, `Customer_Satisfaction_Context`, `Retail_Client_Context` (from `CONTEXT_PACKS`).
- Up to 5 customer scenarios; 2–3 banker scenarios. At most the newest 50 memories.
- Read-only: no writes to the org or Agent Memory. Every read and the template call land in the Wire.
- Copy: "Suggest scenarios", "Suggested 9:42 AM" style, "Already in memory: <label>", "No scenarios yet — open Prompts and click Suggest scenarios", "Try again", reasons "the template didn't respond", "none of the profile reads worked", "nothing in the profile supports a scenario".
- Real customer name and account ID appear in Cumulus and Claude prompts; no placeholders.
- No customer is restricted.

## Review Focus

- Template wraps its JSON in ```json fences or adds prose before it → the parser still finds the JSON object (Task 1 test `parses fenced JSON`).
- Template cites a record with different spacing or case than the corpus (e.g. "Case 00001688") → match is on the identifier as written in the corpus, case-insensitive, trimmed; a record shorter than 3 characters never matches (Task 1 test `rejects short or absent records`).
- A customer with zero memories and every pack empty (empty, not failed) → no template call; reason "nothing in the profile supports a scenario" (Task 1 test `hasFacts`).
- Two clicks racing or a customer switch mid-generation → the UI ignores a reply for a customer no longer selected (Task 4, `live` guard like the existing effects).
- Saved file from an older shape (missing arrays) → treated as no set (Task 2 test `rejects wrong shape`).

---

### Task 1: Shared corpus, parser and evidence check

**Files:**
- Create: `AFD360_Utilities/shared/suggestedScenarios.ts`
- Test: `AFD360_Utilities/test/suggestedScenarios.test.ts`

**Interfaces:**
- Consumes: `CONTEXT_PACKS` (memoryDemo), `ContextItem`, `MemoryItem` (agentMemory).
- Produces:
  - `type EvidenceRef = { kind: "memory"; id: string; label: string } | { kind: "pack"; pack: string; record: string; label: string }`
  - `interface CustomerScenario { id: string; title: string; earlier: string | null; today: string; packs: string[]; lookFor: string; cumulus: string; claude: string; evidence: EvidenceRef[] }`
  - `interface BankerScenario { id: string; title: string; cumulus: string; claude: string; packs: string[]; lookFor: string; evidence: EvidenceRef[] }`
  - `interface SuggestionSet { orgId: string; customerId: string; customerName: string; createdAt: string; customer: CustomerScenario[]; banker: BankerScenario[]; gaps: string[]; trimmed: boolean }`
  - `type PackRead = { pack: string; status: "ok" | "empty" | "failed"; items: ContextItem[]; error?: string }`
  - `interface Corpus { text: string; memoryIds: Set<string>; packText: Map<string, string>; gaps: string[]; trimmed: boolean; hasFacts: boolean }`
  - `buildCorpus(input: { name: string; id: string; today: string; memories: MemoryItem[] | null; packs: PackRead[] }): Corpus` (`memories: null` = the memory read failed)
  - `parseSuggestions(text: string): { customer: unknown[]; banker: unknown[] }` (throws `Error("the template's reply wasn't valid JSON")`)
  - `checkEvidence(raw: { customer: unknown[]; banker: unknown[] }, corpus: Corpus): { customer: CustomerScenario[]; banker: BankerScenario[] }`
  - `evidenceLine(refs: EvidenceRef[]): string`
  - `memoryRef(s: CustomerScenario): EvidenceRef | undefined` (first memory ref when `earlier === null`)
  - `CUSTOMER_PACK_NAMES`, `BANKER_PACK_NAMES`, `MEMORY_CAP = 50`, `ROWS_PER_NEED = 15`, `PACK_CHAR_CAP = 8000`

- [ ] **Step 1: Write the failing tests** in `test/suggestedScenarios.test.ts`:
  - `buildCorpus` header has `Customer: Ann Lee (account ID 001X)`; each memory line has `[memory <id>] <YYYY-MM-DD>:`; memories sorted newest first and capped at 50 with `trimmed: true`; a TOON item with 20 rows keeps header + 15 rows and sets `trimmed`; failed pack yields gap `"<pack> didn't respond"` and a corpus line under `## Sources with no data`; empty pack yields gap `"<pack> had no data"`; memory read failure yields gap `"Memories didn't load"`; `hasFacts` false when no memories and all packs empty/failed.
  - `parses fenced JSON`: ```` ```json\n{"customerScenarios":[…],"bankerScenarios":[]}\n``` ```` and `Here you go: {…}` both parse; garbage throws.
  - `checkEvidence`: keeps a scenario citing a read memory id; drops no-evidence; drops unknown memory id; drops pack record absent from that pack's text; drops customer scenario citing a banker pack (in evidence or `packs`); keeps banker scenario citing a banker pack; `rejects short or absent records`; drops customer scenario with `earlier: null` and no memory ref; caps customer at 5 and banker at 3; assigns ids `c1…`/`b1…`.
  - `evidenceLine` → `"Memory: Denver job (Dec 28) · Service_Case_Context: case 00001688"`.
- [ ] **Step 2: Run** `npx vitest run test/suggestedScenarios.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `shared/suggestedScenarios.ts`. Template JSON field names: `customerScenarios[]` `{title, earlier|null, today, packs, lookFor, cumulus, claude, evidence[]}` and `bankerScenarios[]` `{title, cumulus, claude, packs, lookFor, evidence[]}`; evidence item `{memoryId,label}` or `{pack,record,label}`. Trim rows by keeping each item's first header line and its first `ROWS_PER_NEED` indented rows (packs list newest first), then cut each pack's text to `PACK_CHAR_CAP` at a line boundary.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Commit** `feat(afd360): corpus and evidence check for suggested scenarios`.

### Task 2: Saved-set store

**Files:**
- Create: `AFD360_Utilities/server/suggestionStore.ts`
- Test: `AFD360_Utilities/test/suggestionStore.test.ts`

**Interfaces:**
- Consumes: `SuggestionSet`, `DATA_DIR`.
- Produces: `saveSuggestions(set: SuggestionSet, dir?: string): void`, `loadSuggestions(orgId: string, customerId: string, dir?: string): SuggestionSet | null`. Layout `<dir>/suggestions/<orgId>/<customerId>.json`; ids checked with `SAFE_ID`.

- [ ] **Step 1: Write failing tests** (tmp dir): round-trip; missing → null; corrupt JSON → null; `rejects wrong shape` (`{customer: "x"}`) → null; same customer in two orgs keeps two sets; unsafe id (`../x`) throws on save and returns null on load.
- [ ] **Step 2: Run** `npx vitest run test/suggestionStore.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**, writing to a temp file then `renameSync`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(afd360): save suggested scenarios per org and customer`.

### Task 3: Prompt template and server routes

**Files:**
- Create: `AFD360_Utilities/salesforce/force-app/main/default/genAiPromptTemplates/AFD360_Suggest_Scenarios.genAiPromptTemplate-meta.xml`
- Create: `AFD360_Utilities/server/suggestRoutes.ts` (mounted on `agentMemoryApi` via `agentMemoryApi.use(suggestRoutes)` or added to `agentMemoryRoutes.ts`)
- Modify: `AFD360_Utilities/server/agentMemoryRoutes.ts`

**Interfaces:**
- Consumes: Task 1, Task 2, `beacon`, `newConversationId`, `contextBody`/pack call as in `/context`, `memoryItems`, `sfJson`, `restUrl`, `getOrgCredentials`.
- Produces: `POST /api/agent-memory/suggestions {orgId, customerId} → {set: SuggestionSet | null}`; `POST /api/agent-memory/suggest {orgId, customerId, customerName} → {set: SuggestionSet}`; errors return `{error: <reason>, wire}`.

- [ ] **Step 1: Write the template.** Input `Corpus` (`{!$Input:Corpus}`), version `<prefix>_1`, `status Published`, the spec's template rules verbatim, JSON-only output in the Task 1 shape.
- [ ] **Step 2: Deploy** from `AFD360_Utilities/salesforce`: `sf project deploy start --json -o jdo-gj9q5q --source-dir force-app/main/default/genAiPromptTemplates` — Expected: `status: Succeeded`.
- [ ] **Step 3: Probe generations** with the app's client-credentials token (`POST /einstein/prompt-templates/AFD360_Suggest_Scenarios/generations`, `isPreview:false`, `inputParams.valueMap["Input:Corpus"].value`, `additionalConfig.applicationName: "PromptTemplateGenerationsInvocable"`) on a small corpus — Expected: `generations[0].text` holds JSON. This is the permission check.
- [ ] **Step 4: Implement the routes.** Memory pages read until no `nextPageToken`; 9 packs read in parallel with `Promise.allSettled`; pack with no items or all items non-SUCCESS/TRIMMED = empty. If every read failed → `none of the profile reads worked`; if `!hasFacts` → `nothing in the profile supports a scenario` (no template call); template call with 120 s abort → `the template didn't respond`; nothing kept → `nothing in the profile supports a scenario`. Save only on success. Wire label `Suggest scenarios (prompt template)`.
- [ ] **Step 5: Verify** `npm run typecheck` — Expected: no errors. Live curl on the branch API for Nigel returns a set.
- [ ] **Step 6: Commit** `feat(afd360): AFD360_Suggest_Scenarios template and suggest routes`.

### Task 4: UI and library removal

**Files:**
- Modify: `web/src/api.ts`, `web/src/agentMemory/SidePanel.tsx`, `ScenarioList.tsx`, `GuideBar.tsx`, `AgentMemoryModule.tsx`, `shared/memoryTimeline.ts`, `shared/memoryDemo.ts`, `scripts/write-scenarios-doc.ts` (unchanged unless the export renames), `docs/context-pack-scenarios.md`
- Test: `test/memoryTimeline.test.ts`, `test/memoryDemo.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `memoryApi.suggest/suggestions`.
- Produces: `guideProgress(s: { earlier: string | null; today: string }, sessions: { said: string[] }[]): { earlier: boolean; today: boolean }` — `earlier: null` → `{earlier: true, today: any session said today}`.

- [ ] **Step 1: Update tests**: `memoryTimeline.test.ts` uses an inline `{earlier, today}` fixture with the Lisbon lines and adds the memory-based case; `memoryDemo.test.ts` drops the `SCENARIOS` block, keeps the `CLAUDE_INSTRUCTIONS` tests, and the docs test asserts the page contains "Suggest scenarios" and equals `scenariosMarkdown()`.
- [ ] **Step 2: Run** `npx vitest run test/memoryTimeline.test.ts test/memoryDemo.test.ts` — Expected: FAIL (memory-based case, docs page).
- [ ] **Step 3: Implement**: remove `SCENARIOS`, `Scenario`, `fillPrompt`; rewrite `scenariosMarkdown()` (presenter flow 1–4 from the spec + instructions); `npm run docs:scenarios`. SidePanel gets `action?: ReactNode`. ScenarioList takes `{state, onSuggest, onInsert}` where `state = {status:"idle"|"loading"|"error"|"ready", set?, error?}`; cards show evidence line, Earlier (if any) and Today insert buttons, Cumulus/Claude copy; banker section; notes (time, gaps, trimmed); instructions block. GuideBar takes `scenarios: CustomerScenario[]`, `onOpenPrompts`, empty/error/loading states, and the pre-ticked memory item. Module loads the saved set on customer change and suggests on click with a `live` guard.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(afd360): suggested scenarios in Prompts and Steps; drop the fixed library`.

### Task 5: Live verification, docs, PR

- [ ] **Step 1:** Run the branch app (API 3011, web 5174) and click Suggest scenarios on Nigel E Morris and on Julie Morris (no memories); confirm cards, evidence lines, banker section, notes, Steps picker, pre-ticked memory item, saved set after reload.
- [ ] **Step 2:** CHANGELOG entry, README/architecture note for the new routes and template.
- [ ] **Step 3:** Final whole-branch review; fix Critical/Important.
- [ ] **Step 4:** Commit, push `feat/suggested-scenarios`, open a PR against main.
