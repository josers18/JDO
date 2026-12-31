# Customer_Context_Agent — Agent Spec (perform accepted actions)

Status: **Approved and built.** v13 is active in finsdc3 (`jdo-gj9q5q`); v11 is the rollback. The bundle in the
repo carries one more instruction fix, not yet published (see "As built").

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
