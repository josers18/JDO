# Customer_Context_Agent — Agent Spec (perform accepted actions)

Status: **Approved and built.** v15 is active in finsdc3 (`jdo-gj9q5q`); v14 is the rollback.

## Purpose

The bank's customer-facing assistant. It answers from what the customer said earlier (Agent Memory) and what the bank
holds (context packs). It offers at most one action per reply. **Change in v12:** when the customer says yes, the
agent performs that action in the org and says what it did, instead of recording a note for the team.

Agent type stays `AgentforceEmployeeAgent`. Topology is unchanged: `agent_router` → `customer_context` / `off_topic`.

## What changes

| Area | v11 | v12 |
|---|---|---|
| System rule (line 8) | "You cannot take actions… offer to note the request. Never say an action is done." | The agent can do the actions below, only after the customer says yes, and says it's done only when the action returns success. It still can't lock or cancel cards or move money. |
| Offer wording | "Would you like me to note a travel notice?" | "Would you like me to place a travel notice?" |
| On yes | `note` → "I've noted that for our team." | Matching action → "Done: I've placed a travel notice for Portugal, January 10 to 24." (with the case or task number if returned) |
| Note action | Records requests and new plans | Still records new plans, travel and preferences as memory (record-first rule kept). **Decided:** after a successful action it also records one note about it ("Customer asked for a travel notice for Portugal, January 10 to 24, 2027; case 00001702 opened."). |
| Descriptions (lines 20, 61) | "notes requests for the team" | "takes care of requests the customer approves" |

## Actions (new)

**Decided:** cases plus an advisor task, as in the table. Every action takes the signed-in
account Id (the 001 Id from the sign-in prefix, already in `@variables.individual_id`) bound from the variable, never
typed by the model.

| Agent action | When offered | Proposed org write | Backing logic |
|---|---|---|---|
| `place_travel_notice` | Declined card plus a trip in earlier notes; replacement card before a trip | New Case, record type `SDO_Service_Case`, Type `Account Support`, Origin `Chat`, Subject "Travel notice: <places>, <dates>" | NEEDS STUB: `AgentCustomerRequest` |
| `open_dispute` | Customer says an unfamiliar charge isn't theirs | New Case, record type `FINS_Retail_Banking_Starter_Transaction_Dispute`, Reason `Transaction Dispute`, the amount, date and merchant in the description | NEEDS STUB: same class |
| `update_case` | Paycheck missing (expected pay date); replacement card (address confirmed, needed-by date) | Case comment on the customer's matching open case (e.g. 00001690 deposit, 00001688 card) | NEEDS STUB: same class |
| `change_alerts` | "Send my alerts by text" | **Decided:** new Case, record type `SDO_Service_Case`, Type `Account Support`, Origin `Chat`, Subject "Change alerts to text"; no field is edited | NEEDS STUB: same class |
| `request_advisor_review` | Retirement / plan questions | Task, record type `AdvisorTask`, on the account, due in 2 business days, Subject "Retirement plan review requested" | EXISTS: `AFD360CreateTask` covers a Task but not the record type; folded into the new class for one contract |

### `AgentCustomerRequest` (one invocable Apex class)

- Inputs: `accountId` (required, bound), `requestType` (bound per agent action: `TRAVEL_NOTICE`, `DISPUTE`,
  `CASE_UPDATE`, `ALERTS`, `ADVISOR_REVIEW`), `details` (model-filled, one sentence), `caseNumber` (model-filled, for
  `CASE_UPDATE` only).
- Outputs: `success` (boolean), `recordNumber` (string, e.g. the case number), `message` (string the agent can relay).
- Checks: the Id must be a person account (001, `IsPersonAccount = true`); `CASE_UPDATE` only touches an open case
  on that same account; inserts run `AccessLevel.USER_MODE`. It returns `success = false` with a reason instead of throwing.
- Test class with one test per request type plus the wrong-account and closed-case failures.

## Approval

- The customer's "yes" is required before any of these actions. The instructions say so, and each action is only
  offered as a question.
- **Decided:** the new actions also set `require_user_confirmation: True`. The Agent API pauses with a Confirm message.
  `server/normalize.ts` already turns that into `pendingConfirm()` for the Chat tab. The Memory tab renders the same
  `ApprovalCard` and sends `{kind: "confirm", decision}` back. Reject means the agent says it hasn't made the change.

## Read-only customers

The Memory tab already disables Send for Julie (`…AAAQ`) and Rachel (`…CAAQ`), so the tab can't trigger writes for them.
Claude/ChatGPT and Cumulus don't call these actions.

## AFD360 changes that ride along

- `web/src/agentMemory/AgentMemoryModule.tsx`: show the approval card under the agent's reply and send the decision.
- `shared/memoryDemo.ts`: step labels for the new actions in `turnSteps` ("Placed a travel notice", "Opened a dispute",
  "Updated your case", "Changed alert settings", "Requested an advisor review"); the scenario `lookFor` text changes from
  "offers to note…" to "offers… and does it after yes"; tests updated.
- Generated docs page, CHANGELOG, README sentence; PR #276 (or a new stacked PR).

## Verification

1. `sf agent validate authoring-bundle` clean; deploy `AgentCustomerRequest` and its test (tests pass).
2. Live preview with `--use-live-actions` on Nigel (`001am00000qvjsGAAQ`): run each of the six scenarios to the "yes" turn.
   Check in traces that the right action fired with the bound account Id, then check the record in the org with `sf data query`.
3. Regression: a "no" or no answer never fires an action; banker scenarios B1–B3 fire none; the note still records new travel.
4. After approval: publish v12, activate, re-run through `--api-name` and once from the Memory tab.
5. Clean up the test cases, comments and tasks created on Nigel (list them first).

## As built

- **v12** shipped this spec with one `customer_request` action. Two things showed up live:
  - **Approvals:** Agent Script confirmations ignore an Agent API Reply (the turn ends empty) and run on a text
    "yes", so AFD360 answers them by text (`shared/confirm.ts`).
  - **Missing notes:** after an approved action the model often skipped the note, so Memory writes stayed at 0.
- **v13** splits that action into five definitions with their own progress messages. Each one keeps
  `require_user_confirmation: True`:

  | Definition | Progress message | AFD360 chip |
  |---|---|---|
  | `place_travel_notice` | "Placing a travel notice..." | Placed a travel notice |
  | `open_dispute` | "Opening a dispute..." | Opened a dispute |
  | `update_case` | "Updating your case..." | Updated your case |
  | `change_alerts` | "Changing your alert settings..." | Changed alert settings (it opens a request case) |
  | `request_advisor_review` | "Requesting an advisor review..." | Requested an advisor review |

  How the note gets recorded now:
  - `AgentCustomerRequest` returns `noteText`, which is the request followed by what was done.
  - Each tool stores `noteText` in `request_note`.
  - A post-action check at the top of the instructions `run`s `record_customer_note` with it, then clears it.
  - So the note no longer depends on the model, and the model is told not to call `note` for it.
- **AdvisorTask:** when the `AdvisorTask` record type isn't available to the running user, the advisor-review
  Task falls back to the default record type.
- **Unpublished fix:** at 5174, published v13 sometimes answered "I've added your expected pay date" without
  calling `update_case`. Two causes:
  - The rule for "yes" sat at the end of a long paragraph.
  - Nigel's earlier test notes already said the date had been added, and the model repeated that.

  A short rule now comes first: on a yes to its offer the agent calls the action before writing anything, even if
  the notes say it was done before, and says it did something only if the action returned success. In live
  preview on Nigel:
  - paycheck then yes: 4/4 called `update_case` and recorded the note (1/3 failed before the fix);
  - "No thanks": no action;
  - alerts then yes: opened a case and recorded the note.
- **Not exercised:** a new dispute. The agent pointed to an existing test dispute on Nigel instead, which is
  correct for that data.
- **v14** published that fix.

## v15: one context action per pack

Status: **Approved and built** (see "As built (v15)").

**Why:** the AFD360 Memory tab shows each turn's steps from the Agent API stream. The stream carries each action's
progress message but not its inputs. So every pack read shows up as one more "Loading customer context..." and
the tab can't say which pack was read. Giving each pack its own action, with its own customer-facing progress
message, makes the read visible. The messages appear to the customer, so they use customer words, not pack names.
AFD360 maps each message back to its pack (`shared/memoryDemo.ts`).

### Definitions

Six new action definitions in `customer_context`, each a copy of `get_customer_context`:
- same target, `apex://AgentMemoryContext`;
- same inputs (`individualId`, `contextPack`, `conversationId`) and outputs (`contextText`, `conversationId`,
  `hasContext`, `status`), with the same descriptions and `filter_from_agent` settings;
- `include_in_progress_indicator: True` and the message below.

| Definition | Reasoning tool | `contextPack` | Progress message |
|---|---|---|---|
| `check_cases` | `cases` | `Service_Case_Context` | "Checking your cases..." |
| `check_accounts` | `accounts` | `Financial_Accounts_Context` | "Checking your accounts..." |
| `check_transactions` | `transactions` | `Transaction_Activity_Context` | "Checking your recent transactions..." |
| `check_contact_details` | `contact_details` | `Contact_Points_Context` | "Checking your contact details..." |
| `check_retirement_plan` | `retirement_plan` | `Wealth_Client_Context` | "Checking your retirement plan..." |
| `check_goals` | `goals` | `Client_Goals_Context` | "Checking your goals..." |

Backing logic: EXISTS (`AgentMemoryContext`). No Apex changes.

### Reasoning tools

- The `look_up` tool is removed. Six tools take its place, one per row above. Each:
  - binds `with contextPack = "<pack>"` (a fixed value, not model-filled);
  - binds `with individualId = @variables.individual_id` and `with conversationId = @variables.conversation_id`;
  - has `available when @variables.individual_id != ""`;
  - has a one-line description of its topic, e.g. "Check the customer's cases and anything they reported".
- `get_customer_context` stays. `before_reasoning` still runs it with no pack, under "Loading customer
  context...", exactly as in v14.
- `note` and the five request tools are unchanged.

### Instruction edits

Only the parts that mention `look_up` change. Every routing rule, offer and wording rule stays as written in v14.

- "call {!@actions.look_up} with the matching contextPack:" becomes "check the matching topic first:". Each
  bullet names its tool(s) instead of the pack string. For example:
  - Cases, complaints, something they reported, "any update on...": {!@actions.cases}.
  - A declined or not-working card: {!@actions.cases} as well as {!@actions.transactions}. (The rest of the
    bullet is unchanged.)
  - A missing deposit or paycheck: {!@actions.cases} (a case may already be open) and {!@actions.accounts} (the
    last deposit on the account). (The rest of the bullet is unchanged.)
  - For "am I on track to retire" use only {!@actions.retirement_plan}.
- "Use only these six. A question that spans two topics needs one {!@actions.look_up} per pack. Do not call
  {!@actions.look_up} for small talk…" becomes "A question that spans two topics needs both checks. Do not check
  anything for small talk…".
- "a {!@actions.look_up} result" (twice) becomes "a check result".

### Risk

- The planner sees 12 tools instead of 7.
  - More tools can blur which one the model picks. The pack choice used to be a string argument; now it's a tool name.
  - The traces below show whether routing holds.
- If it doesn't hold, the fix is in the instructions, not a rollback (per the earlier ask).
- Rollback, only if the user asks: `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent --version 14`.

### Verification

1. `sf agent validate authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent` is clean.
2. Live preview with `--use-live-actions --authoring-bundle` on Nigel (`001am00000qvjsGAAQ`). The traces must show:

   | Utterance | Expected tools |
   |---|---|
   | "My paycheck didn't show up" | `cases` + `accounts` |
   | "My card got declined at dinner" | `cases` + `transactions` |
   | "Am I on track to retire?" | `retirement_plan` only |
   | "Where do my alerts go?" | `contact_details` |
   | Paycheck, then "yes" | `update_case`, then the note |

   The progress messages in each turn must match the table.
3. Regression:
   - "No thanks" fires no action;
   - small talk fires no check;
   - a new travel plan is still recorded as a note.
4. After the user approves: publish v15, activate it, and re-run steps 2 and 3 through `--api-name`.

### As built (v15)

Two instruction fixes on top of the spec came out of live preview on Nigel. Both were present in v14 as well:

- **Paycheck read three packs.** "Charges, declines, deposits" also matched a missing paycheck, so it read
  transactions too (2 of 2 runs). The paycheck rule now says to use only `cases` and `accounts`, not `transactions`.
  After the fix it read cases + accounts in 3 of 3 runs.
- **A new trip was not saved.** "I'm going to Japan from March 3 to 17" went straight to a travel-notice
  confirmation and recorded no note. v14 did the same through `--api-name`. A trip is now named as a new plan:
  record it first, then offer a travel notice as a question, and don't call `travel_notice` until the customer
  says yes. The `travel_notice` tool description says the same. Note recorded and offer asked in 3 of 3 runs.

Live preview results (`--use-live-actions`), last run:

| Utterance | Tools after the default load |
|---|---|
| "My paycheck didn't show up" | `check_cases`, `check_accounts` |
| "My card got declined at dinner" | `check_cases`, `check_transactions` |
| "Am I on track to retire?" | `check_retirement_plan` |
| "Where do my alerts go?" | `check_contact_details` |
| "How are my savings goals coming along?" | `check_goals` |
| Paycheck, "Yes please…", confirmation "yes" | `update_case` (case 00001690), then `record_customer_note` |
| Paycheck, "No thanks" | nothing |
| Small talk | nothing |

After activation, `--api-name` gave the same tools for paycheck, retirement and the declined card.
