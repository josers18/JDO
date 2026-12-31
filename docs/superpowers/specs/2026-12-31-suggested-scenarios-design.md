# Suggested scenarios for the AFD360 Memory tab

Status: draft for review, 2026-12-31. Applies to `AFD360_Utilities` (Memory tab) and finsdc3 (`jdo-gj9q5q`).

## Why

The Memory tab's scenarios come from one fixed library (`SCENARIOS` in `shared/memoryDemo.ts`) worded to "work for whoever is selected". In a demo they don't fit the person on screen: every customer is "heading to Lisbon", and each scenario plants its own history with an **Earlier** line instead of using the history the customer already has. Scenarios exist to show the agent recalling context, so they have to come from that customer's real memories and bank data.

## What it does

When you click **Suggest scenarios**, the app reads the selected customer's Agent Memory memories and all 9 context packs, puts them together as one corpus, and sends the corpus to a new prompt template in finsdc3. The template writes a set of scenarios for that customer, each with the evidence it rests on. The app checks the evidence against the corpus, saves the set for that customer, and shows it in the Prompts side bar and the Steps scenario picker.

- **Customers with memories and bank data:** scenarios combine the two (for example the Denver move memory with the mailing address on file, or with the open declined-card case).
- **Customers with only one of the two:** scenarios use whichever exists.
- **Customers with neither, or nothing that supports a scenario:** an empty state (see Failure and empty states).

## Goals

- Every suggested scenario fits the selected customer and names their real facts.
- Nothing is invented. Every fact in a scenario's lines is backed by a memory or a context-pack record, and the card shows that evidence.
- One click, run only when you ask, with results that survive a reload so you can prepare during rehearsal.
- The reads and the template call show in All calls, like every other call the tab makes.

## Non-goals

- The **Statements** panel (`TOPICS`, "What Nigel might say") doesn't change. Statements are new things to plant into memory, so they don't need history.
- No change to `Customer_Context_Agent` and no new agent.
- No automatic generation when a customer is picked.

## Anti-goals

- A scenario that states something the customer never said and the data doesn't show.
- A generic scenario that fits anyone, including the fixed library coming back as a fallback.
- A customer scenario that leans on banker-only data (call history, CSAT/NPS, segment, risk rating), since the customer-facing agent can't see it.
- Suggesting scenarios creating memories or changing records. Generation is read-only.

## Approaches considered

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| A. Fixed rules in the app that map corpus patterns to templates | Instant and predictable, but not creative; memories are free text, so matching is by keyword | Not chosen |
| **B. A prompt template in finsdc3 writes the scenarios from a corpus the app builds** | Creative and grounded in the customer's facts, stays in Salesforce, one call in All calls; costs a template to build and some seconds per click | **Chosen** |
| C. Ask `Customer_Context_Agent` in a hidden session | Can already read every pack, but Agent Memory could turn the session into memories, polluting the data scenarios come from | Ruled out |
| D. A dedicated internal agent (for example Scenario_Builder) with only the read-only memory and context actions, called through the Agent API | Everything in Salesforce and reusable by Cumulus or Claude, but 30–60 seconds and the scenarios come back as reply text to parse | Considered, not chosen; we stayed with B |

Within B, the template could also read the packs itself through an Apex resource. Prompt Builder can ground on Apex, but the Agent Memory docs list no prompt-template path, and the reads would disappear from All calls. **Chosen:** the app reads the packs and passes them to the template as input.

## Decisions

### Trigger and placement

- A **Suggest scenarios** button in the Prompts side bar header, next to the "Prompts" title. The `SidePanel` header gets a slot for it.
- Generation runs only on that click. Nothing runs when a customer is picked.
- While it runs, the button shows progress, and the Prompts panel shows that the profile is being read.

### The corpus

One click makes these reads for the selected customer (account ID, `001…`), all of which the server already supports:

- **The memory list:** `/memories`, category `Customer_Memory`, every page (the route returns 50 per page with a page token).
- **All 9 context packs** through `/context`, each with `account_id`:
  - Customer packs: `Service_Case_Context`, `Financial_Accounts_Context`, `Transaction_Activity_Context`, `Contact_Points_Context`, `Wealth_Client_Context`, `Client_Goals_Context`.
  - Banker packs: `Interaction_History_Context`, `Customer_Satisfaction_Context`, `Retail_Client_Context`.

The app puts the results together as one text corpus:

- A header with the customer's name and account ID.
- Each memory with its ID and date.
- Each pack by name, with its records, each record keeping the identifier it already carries (a case number, an account number, a transaction date and amount).

**Partial reads.** If a read fails or comes back empty, the app keeps going with the reads that worked:

- The corpus tells the template which sources failed and which were empty, so it doesn't read a missing pack as "the customer has none".
- The Prompts panel notes each gap with the saved set, for example "Transaction_Activity_Context didn't respond".
- Only when every read fails does the click end in the failure empty state.

**Size cap.** The corpus has a size cap, and trimming drops the oldest material first:

- At most the newest 50 memories.
- The newest records in each pack.
- When anything is trimmed, the Prompts panel notes that the profile was trimmed.

### The prompt template

- A new Flex prompt template in finsdc3 (`einstein_gpt__flex`) with one text input (`primitive://String`) carrying the corpus. The repo already has a precedent in `DC_MulticlassModelExplanation`.
- **Model:** Claude Sonnet 4.6 (`sfdc_ai__DefaultBedrockAnthropicClaude46Sonnet`). It already runs on a Flex template in finsdc3: active version 21 of `Product_Feature_Brochure`.
- The template lives in `AFD360_Utilities/salesforce/` and deploys with the rest of the app's metadata.
- The app calls it through the Connect REST prompt-template generations resource, and the call shows in All calls.
- The template returns structured data (JSON) with:
  - **Customer scenarios:** up to 5, only as many as the evidence supports. Each has:
    - a title;
    - an **Earlier** line, only when the scenario rests on bank data rather than an existing memory;
    - a **Today** line;
    - the packs it relies on;
    - what a good reply does;
    - a Cumulus brief;
    - a Claude/ChatGPT prompt;
    - its evidence.
  - **Banker scenarios:** 2–3. Each has a title, a Cumulus prompt, a Claude/ChatGPT version of the same ask, the packs, what a good reply does and its evidence.
- **Evidence is a list of structured references, not free text.** Each reference is one of:
  - a memory, by its memory ID;
  - a pack record, by the pack name plus the record's identifier from the corpus, for example `Service_Case_Context` plus case `00001688`.

  Each reference also carries a short label for display, for example "Denver job (Dec 28)" or "case 00001688, debit card declined".
- **Prompts name the customer.** The customer's real name and account ID are written straight into the Cumulus briefs and Claude/ChatGPT prompts, with no placeholders. Cumulus briefs still assume the banker has the customer's Account page open.
- Rules for the template's instructions:
  - Use only facts present in the corpus. Don't add details the data doesn't show (a hotel charge in Austin supports "a trip to Austin", not "visiting my daughter").
  - Combine memories and bank data when both exist.
  - A scenario built on an existing memory has no Earlier line, because the memory is already there.
  - A scenario built only on bank data has an Earlier line that plants a memory, and every fact in that line is backed by the data.
  - Customer scenarios cite only memories and the 6 customer packs. Banker scenarios may also cite the 3 banker packs.
  - Don't treat a failed or empty source as evidence of absence.

### The evidence check in the app

Before saving, the app checks each scenario against this click's corpus and drops:

- Any scenario with no evidence.
- Any scenario with a reference that isn't in this click's corpus: a memory ID it didn't read, or a pack record it didn't receive.
- Any customer scenario whose evidence cites a banker pack.

It keeps the rest, and if no customer scenario is left, it shows the empty state.

### What you see

**Prompts side bar**, in order:

- The customer scenario cards: Earlier and Today with insert buttons, plus the Cumulus and Claude copy buttons.
- The banker scenarios, each with a Cumulus copy button and a Claude/ChatGPT copy button. Banker scenarios appear only here, never in the Steps picker.
- The Claude/ChatGPT instructions block, as today.

**Evidence on each card:** a muted line under the title listing what the scenario rests on, built from the references' labels, for example "Memory: Denver job (Dec 28) · Service_Case_Context: case 00001688, debit card declined".

**Notes with the saved set:**

- When it was made, for example "Suggested 9:42 AM". A saved set is never marked stale; clicking Suggest scenarios again is how you refresh it.
- Any sources that failed or were empty.
- Whether the profile was trimmed.

**Steps picker:**

- It lists the saved set's customer scenarios.
- Until a set exists for the customer, it reads "No scenarios yet — open Prompts and click Suggest scenarios", with a button that opens the Prompts side bar.

**Steps checklist for a scenario built on an existing memory:**

- The first item is already ticked and reads "Already in memory: Denver job (Dec 28)", using the memory's label.
- The checklist starts at the Today step.
- Scenarios with an Earlier line keep today's checklist, starting with sending Earlier.

### Saving

- The app saves the last set for each customer on disk, next to the org data, keyed by org and customer, so the same customer in two orgs keeps two sets.
- The set stays until you click Suggest scenarios again, which replaces it.
- A saved set reappears when you come back to that customer, and after a reload or a server restart.
- A saved file that is missing, unreadable or corrupt counts as no set: the Steps picker shows its empty state and Prompts offers Suggest scenarios.

### Failure and empty states

- If the template fails, times out, or returns nothing that passes the evidence check, the Prompts panel and the Steps picker show an empty state with the reason and a **Try again** button.
- Reasons include "the template didn't respond", "none of the profile reads worked" and "nothing in the profile supports a scenario".
- There is no fallback to generic scenarios.

### The fixed library

- Remove `SCENARIOS` and its 10 entries from `shared/memoryDemo.ts`.
- Keep `CLAUDE_INSTRUCTIONS` and `CONTEXT_PACKS`.
- The generated docs page (`npm run docs:scenarios`) keeps the Claude/ChatGPT instructions and a presenter flow rewritten for Suggest scenarios:
  1. Pick the customer.
  2. Open Prompts and click Suggest scenarios.
  3. Send the Earlier line if the scenario has one, and wait for the memory.
  4. Start a new conversation and send Today.
- Tests that use the library switch to inline fixtures:
  - `test/memoryDemo.test.ts`.
  - `memoryTimeline.test.ts`, which uses the "card-declined-trip" lines.
  - The `docs:scenarios` test, which needs a new definition for the rewritten page.

## Constraints

- **Org:** finsdc3, alias `jdo-gj9q5q`; pass `-o jdo-gj9q5q --json` on every `sf` call.
- **Agent:** packs are read as `Customer_Context_Agent`, where all 19 packs are associated. The agent itself is unchanged and stays on v17.
- **Prompt templates:** publishing a version makes it immutable. A change means a new version and repointing `activeVersionIdentifier`.
- **Permission:** during the build, check that the Salesforce user the app signs in as may call the prompt-template generations resource for the new template.
- **Read-only:** generation reads memories and packs and writes nothing to the org or Agent Memory.
- **Visibility:** all reads and the template call go through the server's Wire so they show in All calls.
- **Customers:** none are restricted; any customer can be suggested for.
- **Code and metadata** go through a PR; this design doc goes straight to main.

## Left to the builder

- The template's API name, the exact JSON field names and the corpus text format.
- How many of the newest records each pack keeps, and the exact corpus size cap.
- How the server parses the template's JSON and what counts as a timeout.
- The on-disk file layout for saved sets.
- Test design: the evidence check, the partial-read and trim notes, and the saved-set handling (including a corrupt file) need unit tests. Generation is verified live on Nigel E Morris and on a customer with no memories.
