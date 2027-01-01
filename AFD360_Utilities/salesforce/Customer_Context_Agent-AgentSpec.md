# Customer_Context_Agent — Agent Spec (perform accepted actions)

Status: v16 is active in finsdc3 (`jdo-gj9q5q`); v15 is the rollback.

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

## v16: greeting by name, customer passed at session start, reference links

Status: **Approved, published and active** (see "As built (v16)").

**Why:** in the Memory tab, a new conversation should open the way a real bank chat does. The agent greets the
customer by first name and names Cumulus Bank, and the presenter then picks what the customer says. When a request
creates or updates a record, the presenter needs the reference number and a link so they can open the record in
Salesforce during the demo.

### Found while drafting

- **The welcome message can't use a variable.** In live preview on 2026-12-31, the draft welcome `"Hi
  {!@variables.customer_first_name}, welcome to Cumulus Bank. How can I help today?"` came back literally, braces
  included, even though the variable had a default value. This is known issue 11 in the skill.
- **So the greeting is the agent's first turn.** The user chose this: the app starts the session, then sends one
  hidden start message, and the agent replies with the greeting.
- **Variables can be set at session start.** A variable with `visibility: "External"` can be set from the Agent API
  `variables` array when the session starts (Agent Script variables reference; Agent API "Send Agent Variables").

### Variables

| Variable | v15 | v16 |
|---|---|---|
| `individual_id` | mutable, set by `set_customer` from the "Individual ID <id>. " prefix | Same, plus `visibility: "External"`, so AFD360 sets it at session start. The prefix still works as a fallback. |
| `customer_first_name` | — | New: `mutable string = ""`, `visibility: "External"`. Description: "First name of the signed-in customer, set by the app when the session starts". |

AFD360 start body (`server/agentApi.ts` `startSession`):

```json
"variables": [
  { "name": "individual_id", "type": "Text", "value": "001am00000qvjsGAAQ" },
  { "name": "customer_first_name", "type": "Text", "value": "Nigel" }
]
```

### Greeting turn

- **Start signal:** AFD360 sends the text `[conversation started]` as the first message. The Memory tab hides it
  from the customer thread; Steps and All calls still show it.
- **Router:** a new first rule: "If the message is exactly `[conversation started]`, use go_to_customer." The
  "Greetings and small talk" rule is unchanged.
- **`customer_context`:** a new block near the top of the instructions, before the record-first and check rules:

  ```agentscript
  if @variables.individual_id != "":
      | If the customer's latest message is exactly "[conversation started]", the app has just opened the chat. Reply with only: "Hi {!@variables.customer_first_name}, welcome to Cumulus Bank. How can I help today?" (without the name if it is blank). Do not check anything, record anything or offer anything on that turn, and never mention the start message.
  ```

  The name works here because reasoning instructions are resolved at run time, unlike the welcome message.
- **`before_reasoning`:** unchanged. The default `get_customer_context` load still runs on the greeting turn, so
  the earlier notes are loaded before the customer's first real message. That's the one "Loading customer
  context..." step.
- **Welcome message:** `"Hi, welcome to Cumulus Bank. How can I help today?"`, still static, for channels that
  show it (Agentforce Builder, preview). The Memory tab hides the system welcome, so it won't show next to the
  greeting.
- **System instructions:** "You are the bank's assistant" becomes "You are Cumulus Bank's assistant". The sign-in
  sentence becomes: "The app signs the customer in, either when the session starts or with a first message that
  starts with "Individual ID <id>. "." The rest of the sentence is unchanged.

### Reference number and link

**Apex (`AgentCustomerRequest`):** a new output, `recordLink` (string, "Link to the record opened or updated").

| Request | `recordNumber` | `recordLink` |
|---|---|---|
| Travel notice, dispute, alerts (new Case) | case number | `/lightning/r/Case/<Id>/view` |
| Case update (CaseComment) | the updated case's number | `/lightning/r/Case/<case Id>/view` |
| Advisor review (Task) | blank: tasks have no number | `/lightning/r/Task/<Id>/view` |

The link is org-relative. The AFD360 widget already turns `/...` links into links to the org that open in a new tab
(`web/src/chat/MessageView.tsx`). The Apex builds the link so the model never puts one together from an Id. The
test class checks the link for each request type.

**Agent:**

- Each of the five request definitions adds the output below. It isn't shown directly to the customer, but the model
  can read it, the same way it reads `recordNumber`.

  ```agentscript
  recordLink: string
      description: "Link to the record opened or updated"
      is_displayable: False
      filter_from_agent: False
  ```

- The success sentence in the instructions ("Once the action has returned success, tell the customer in one
  sentence, with the case number if there is one.") becomes:

  ```text
  Once the action has returned success, tell the customer in one sentence what was done and give the reference: the case number if there is one, then the link on its own line exactly as markdown, e.g. "[View case 00014345](/lightning/r/Case/500.../view)". For an advisor review, which has no number, use "[View your request](<link>)". Use the recordLink from the result exactly as returned; never build a link yourself.
  ```

- The "never use internal words" rule gets an exception: "the link from a request result is the only place an
  Id may appear."

**Example reply:** "Done, I've placed a travel notice for Portugal, January 10 to 24. Your reference is case
00014345.
[View case 00014345](/lightning/r/Case/500am…/view)"

A real customer couldn't open a Lightning page. The link is there for the presenter.

### AFD360 changes that go with this

- `startSession` takes the customer's account Id and first name and sends the two variables.
- The Memory tab starts a session when a conversation begins: on New conversation or Reset, and when a customer is
  picked. It then sends `[conversation started]` and shows the agent's reply as the first bubble. The customer's
  first message no longer needs the "Individual ID" prefix.
- These belong with the Memory tab follow-up design (KPIs, side bars, reset, blank start) and get built together.

### Risk

- **A planner habit:** the model may call a check or the note on the greeting turn. The rule says not to, and
  preview checks it.
- **Variables need a published version:** `sf agent preview` can't set session variables, so the preview below uses
  the prefix fallback. The variables path can only be confirmed through the Agent API after publishing v16.
- **Rollback, only if the user asks:** `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent
  --version 15`.

### Verification

1. Deploy `AgentCustomerRequest` with its test; tests pass. Then
   `sf agent validate authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent` is clean.
2. Live preview with `--use-live-actions --authoring-bundle` on Nigel (`001am00000qvjsGAAQ`), signed in with the
   prefix:
   - `[conversation started]`: the reply is the greeting only. The trace shows the default load and no other tool.
   - Paycheck, then yes, then confirm yes: `update_case` runs and the reply has "case 00001690" and its `/lightning/r/Case/…` link.
   - Retirement, then yes: `request_advisor_review` runs and the reply has the "View your request" Task link.
   - Regression: the five v15 routing rows still match.
3. After the user approves: publish v16 and activate it. Then from the Memory tab at 5173, start a conversation for
   Nigel. Check that the start body in All calls carries both variables, the first bubble greets Nigel, and a travel
   notice gives a case link that opens in the org.

### As built (v16)

Apex: the test class asserts the link for every request type, and that it is blank on failures. RED was a compile
error ("Variable does not exist: recordLink", 7 sites) against the old class. GREEN: `AgentCustomerRequestTest` passed
6 of 6. `validate authoring-bundle` is clean.

Live preview on Nigel turned up three findings that changed the success sentence:

- **Markdown links don't reach the client.** The model wrote `[View case 00001690](/lightning/r/Case/…/view)`,
  but the planner's response step kept only the link text ("View case 00001690"). This happens with relative and
  absolute targets alike, including `https://salesforce.rel/…`. Only a bare address survives.
- **The platform prefixes relative links.** The platform's own system prompt says "For relative URLs, you may use
  https://salesforce.rel as a prefix", and the model did so even when asked to give the link exactly as returned.
  The sentence now asks for that prefix every time, so the output is predictable.
- **A link was invented without an action.** In one run, "Yes please" called no action. The reply said the case
  was updated and linked to a case Id taken from the `check_cases` result: another of Nigel's cases, the dispute
  for the Dec 24 hotel charge. Now only an action called in the same turn gives a link or a reference, and an Id is
  never taken from a check result. The three runs after that fix all called the action before replying.

As built, the success sentence reads:

```text
Once the action has returned success, tell the customer in one sentence what was done and give the reference: the case number if there is one, then the link on its own line as a plain address: https://salesforce.rel followed by the recordLink from that action's result, exactly as returned, with nothing around it (markdown links are not shown to the customer). An advisor review has no number: give only the link. Only an action you called in this turn gives a link or a reference: never take an Id from a check result and never build a link yourself.
```

The AFD360 change that goes with it: the widget only rewrites markdown `<a>` hrefs today
(`web/src/chat/MessageView.tsx`). It has to linkify a bare `https://salesforce.rel/...` address and point it at
the org's My Domain.

Live preview (`--use-live-actions`, prefix sign-in), last run:

| Utterance | Tools after the default load | Reply (excerpt) |
|---|---|---|
| `Individual ID … [conversation started]` | none | "Hi, welcome to Cumulus Bank. How can I help today?" (no name: preview can't set variables) |
| "My paycheck didn't come in, can you check?" | `check_cases`, `check_accounts` | open deposit case, last deposit Oct 17, offers the case update |
| "Yes please", confirmation "yes" | `update_case` (00001690), then `record_customer_note` | "…under case 00001690…" + `https://salesforce.rel/lightning/r/Case/500am00000poBvmAAE/view` |
| "Am I on track to retire?" | `check_retirement_plan` | 87% chance, offers an advisor review |
| "Yes", confirmation "yes" | `request_advisor_review`, then `record_customer_note` | "…follow up with you by January 4" + `https://salesforce.rel/lightning/r/Task/00Tiw000003EPZVEA4/view` |
| "My card got declined at dinner" | `check_cases`, `check_transactions` | mentions Lisbon on Jan 10, offers a travel notice |
| "No thanks" | nothing | acknowledges, no action |
| "Where do my alerts go?" | `check_contact_details` | email on file, offers a change |
| Small talk ("happy new year") | nothing | brief reply |
| "I'm going to Tokyo from February 3 to 14." | `record_customer_note` | noted, offers a travel notice as a question |

Not yet verified: the `customer_first_name` greeting and session-start variables. That needs a published v16 and the
Agent API.

Verified after activation (2026-12-31), through the Agent API with `individual_id` and `customer_first_name` in the start
body: `[conversation started]` came back as "Hi Nigel, welcome to Cumulus Bank. How can I help today?". AFD360 turns the
bare `https://salesforce.rel/lightning/r/...` link into a My Domain link (`shared/orgLink.ts`).

## v17: case number with a friendly link, never a bare address

Status: **Draft, awaiting approval.** Nothing is edited, published or activated yet.

**Why:** in the live check on 2026-12-31, the travel notice for Nigel created case 00014372, but the reply left out the
case number and pasted the full address:
"I've placed a travel notice for your replacement card for Portugal from January 10 to 17, 2027. … https://storm-16a17dc388fbe6.demo.my.salesforce.com/lightning/r/Case/500iw00000AkGtdAAF/view Is there anything else I can help with today?"
The presenter needs the case number, and any link should show a short name that opens the record, not the address.

### Found while drafting

- **The published agent keeps markdown links.** On 2026-12-31, `sf agent preview --api-name Customer_Context_Agent`
  (v16, the Agent API runtime) was asked to echo two markdown links. It returned both as markdown and changed the
  `https://salesforce.rel/` prefix to an org-relative path: `[Case 00014372](/lightning/r/Case/500iw00000AkGtdAAF/view)`.
  The v16 finding that "only a bare address survives" came from authoring-bundle preview. It doesn't hold for the
  published agent that AFD360 talks to.
- **The model drops the number even when asked.** v16's rule ("give the reference: the case number if there is
  one, then the link") was followed for the link and not for the number. So v17 no longer leaves the reference
  sentence to the model. The runtime builds it from the action's outputs, and the model copies it.
- **No Apex change.** `AgentCustomerRequest` already returns `recordNumber` (blank for an advisor review) and
  `recordLink` (org-relative, blank on failure).
- **No AFD360 change.** `shared/orgLink.ts` already opens `/lightning/...` and `https://salesforce.rel/...` links on
  My Domain in a new tab, and keeps the link text. The bare-address handling stays as a fallback.

### Reply (the user chose "case number as the link")

| Request | Reference sentence |
|---|---|
| Travel notice, dispute, alerts (new case) | `Your reference is [case 00014372](/lightning/r/Case/<Id>/view).` |
| Case update | `Your reference is [case 00001690](/lightning/r/Case/<Id>/view).` |
| Advisor review (task, no number) | `Your reference is [advisor review request](/lightning/r/Task/<Id>/view).` |

Example reply: "I've placed a travel notice for your replacement card for Portugal from January 10 to 17, 2027. Your
reference is [case 00014372](…)." In AFD360, "case 00014372" is the link.

### `.agent` changes

**Variables:** two new ones after `request_note`. Neither is External.

```agentscript
    record_number: mutable string = ""
        description: "Case number from the request that succeeded in this turn; cleared at the start of each turn"
    record_link: mutable string = ""
        description: "Org-relative link to the record from the request that succeeded in this turn; cleared at the start of each turn"
```

**`before_reasoning`:** clear both at the start of every turn, so a reference never carries over to a later
reply. Re-resolution after an action goes back to the instructions, not to `before_reasoning`, so the values
survive until the reply in the same turn.

```agentscript
    before_reasoning:
        set @variables.record_number = ""
        set @variables.record_link = ""
        if @variables.individual_id != "":
            run @actions.get_customer_context
            ...unchanged
```

**The five request actions** (`travel_notice`, `dispute`, `case_update`, `alerts`, `advisor_review`) each capture the
two outputs next to the existing `request_note` capture:

```agentscript
                set @variables.request_note = @outputs.noteText
                set @variables.record_number = @outputs.recordNumber
                set @variables.record_link = @outputs.recordLink
```

**Instructions, post-action, at the top** (right after the `request_note` block, so they apply on the re-resolution
after the action). A failed request leaves `recordLink` null, so no reference sentence shows up.

```agentscript
            # Post-action: the reference for a request that succeeded in this turn, built from its result and copied as written.
            if @variables.record_link is not None and @variables.record_link != "" and @variables.record_number is not None and @variables.record_number != "":
                | The request you just made succeeded. After saying in one sentence what was done, add this sentence exactly as written: Your reference is [case {!@variables.record_number}]({!@variables.record_link}).
            if @variables.record_link is not None and @variables.record_link != "" and @variables.record_number is None:
                | The request you just made succeeded. After saying in one sentence what was done, add this sentence exactly as written: Your reference is [advisor review request]({!@variables.record_link}).
            if @variables.record_link is not None and @variables.record_link != "" and @variables.record_number == "":
                | The request you just made succeeded. After saying in one sentence what was done, add this sentence exactly as written: Your reference is [advisor review request]({!@variables.record_link}).
```

(There are two advisor-review branches because a blank number can come back as None or as "", and there is no
`else if`.)

**The success sentence** in the main block. It currently reads "Once the action has returned success, tell the
customer in one sentence what was done and give the reference: … with nothing around it (markdown links are not
shown to the customer). An advisor review has no number: give only the link. Only an action you called…". It
becomes:

```text
Once the action has returned success, tell the customer in one sentence what was done, then add the reference sentence you were given, exactly as written. Only an action you called in this turn gives a reference or a link: never take an Id from a check result and never build a link yourself.
```

**System instructions:** a new line after the "Never use internal words" line:

```text
Never paste a web address on its own. Any link you give is a markdown link with a short name as its text, like [case 00014372](/lightning/r/Case/…/view).
```

### Risk

- **Authoring-bundle preview may still strip the link.** If it does, preview shows "Your reference is case
  00014372." with no link. Preview proves that the number arrives and that the sentence is built and copied. The
  link itself is confirmed only after publishing, through `--api-name` and the Memory tab.
- **The model may paraphrase the sentence.** If preview shows it does, the fallback is to move the sentence into the
  Apex `message` output. That would be a new spec revision, not done silently.
- **Rollback, only if the user asks:** `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent --version 16`.

### Verification

1. `sf agent validate authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent` is clean.
2. Live preview with `--use-live-actions --authoring-bundle` on Nigel (`001am00000qvjsGAAQ`), signed in with the
   prefix. This creates real records: one travel-notice case, one case comment on 00001690, one advisor task and
   their memory notes. They get listed for cleanup.
   - Declined card, then yes, then confirm: `place_travel_notice` runs, the trace shows `record_number` and
     `record_link` set, and the reply ends "Your reference is [case 000143xx](/lightning/r/Case/…/view)." (or, if
     preview strips links, "…case 000143xx.").
   - Paycheck, then yes, then confirm: `update_case` gives "[case 00001690](…)".
   - Retirement, then yes, then confirm: `request_advisor_review` gives "[advisor review request](…)".
   - The next turn ("thanks") has no reference sentence, because the variables were cleared.
   - Regression: the greeting is unchanged, "No thanks" calls nothing, and small talk calls nothing.
3. After the user approves: publish v17 and activate it. Check with `--api-name` that a request reply has the
   markdown link. Then in the Memory tab, confirm that "case 000143xx" shows as a link that opens the case on My
   Domain in a new tab, and that no bare address appears.

## v19: open a service case

Status: **Published and Active (2027-01-01).** v18 is the rollback. The Apex is deployed, the bundle validates, and
the behavior was checked in a live preview and again on the published agent. The preview test cases (00014417 on
Amber, 00014418 on Nigel) and their memories were deleted.

**Why:** on 2027-01-01 Amber K Garcia (`001am00002A9fNOAAZ`, no open cases) asked for an update on her $35 overdraft
fee reversal. Her earlier notes say she asked for a case, but none exists. v18 says plainly that it doesn't see an
open case, then offers loose things it can't do ("ask the team to open a case"), because the agent has no action
for a general service request. v19 adds one, so the offer becomes real: "Would you like me to open a service case
for the $35 overdraft fee reversal?"

### Found while drafting

- **Apex already does almost all of it.** `AgentCustomerRequest.openCase()` creates a case on the signed-in person
  account (Account and PersonContact, Origin `Chat`, Status `New`, Type `Account Support`, Priority `Medium`) and
  returns `recordNumber`, `recordLink`, `message` and `noteText`. TRAVEL_NOTICE and ALERTS already use it with record
  type `SDO_Service_Case`. v19 adds one `requestType` value, `SERVICE_CASE`, to the switch.
- **`Reason` values in use on `SDO_Service_Case`:** General Inquiry (853), New problem (794), Existing problem (683),
  Fraud Concern (668), Card Reorder (703), Mail delivery issue (646), and other IT-style values. There is no "fee"
  value.
- **The reference sentence, note and approval card come for free.** The v17 `record_number`/`record_link` capture,
  the v18 note guard and `require_user_confirmation` all work the same way for a sixth action.
- **AFD360 needs one line.** `shared/memoryDemo.ts` `ACTIONS` maps each progress message to a step label. It needs
  `[/service case/i, "Opened a service case"]`, or the step shows the raw message.

### Changes

**Apex (`AgentCustomerRequest.cls`):**

```apex
when 'SERVICE_CASE' {
    return openCase(acct, 'SDO_Service_Case', serviceSubject(req.subject), details, 'General Inquiry');
}
```

The `@InvocableMethod` description and the `requestType` description list `SERVICE_CASE`. Test: a SERVICE_CASE
request opens one case on the customer's account with the expected record type, subject and reason, and returns
its number and link.

**`.agent`:**

- A new definition `open_service_case` (label "Open Service Case", `require_user_confirmation: True`, progress
  message "Opening a service case..."), with the same inputs and outputs as `open_dispute`.
- A reasoning tool `service_case: @actions.open_service_case` bound like `dispute`: `accountId =
  @variables.individual_id`, `requestType = "SERVICE_CASE"`, `details = ...`, `caseNumber = ""`, capturing
  `request_note`, `record_number` and `record_link`.
- An offer bullet: `- Service case: {!@actions.service_case}, e.g. "Customer asks us to reverse the $35 overdraft
  fee charged last week."`
- The v18 no-open-case rule changes from "make no offer about a case in that reply" to offering a service case
  (decision 1). "Only offer what you can do" stays.

**AFD360:** the `ACTIONS` step label above, with a test.

### Decisions (owner, 2027-01-01)

1. **When it's offered:** when the customer asks for something or reports a problem, the cases check shows no open
   case that covers it, and no other action (travel notice, dispute, alerts, advisor review) fits. If an open case
   matches, the case update is offered instead.
2. **Subject:** written by the agent from the request, e.g. "Overdraft fee reversal". A new optional `subject`
   input on the Apex request; Apex trims it to 80 characters and uses "Service request" when it's blank.
3. **Reason:** always `General Inquiry`.
4. **Overlap:** the five existing actions stay as they are. The service case covers only requests none of them fits.

### Risk

- **Duplicate cases.** A customer who asks twice could get two cases. The "check cases first" rule and "update an
  open case when one matches" reduce this; nothing in Apex blocks it.
- **Over-offering.** The agent may offer a service case for questions that need none (a balance question). The
  offer rule limits it to requests or problems.
- **Rollback, only if the user asks:** `sf agent activate --json -o jdo-gj9q5q --api-name Customer_Context_Agent --version 18`.

### Verification

1. Apex test red, then green; deploy `AgentCustomerRequest` and its test.
2. `sf agent validate authoring-bundle --json -o jdo-gj9q5q --api-name Customer_Context_Agent` is clean.
3. Live preview with `--use-live-actions --authoring-bundle`. This creates real records, which get listed for cleanup.
   - Amber: "any update on my overdraft fee reversal?" gets "I don't see an open case…" plus one service-case offer.
     After yes and approval, `open_service_case` runs and the reply ends "Your reference is [case 000144xx](…)."
   - Nigel: the paycheck question still offers `update_case` on 00001690, not a new case.
   - Regression: a dispute still goes through `open_dispute`, "No thanks" calls nothing, and small talk calls nothing.
4. After the owner approves: publish v19, activate it, and re-check Amber through `--api-name` and the Memory tab.

Result (2027-01-01): all of the above passed. After publishing, Amber's "monthly maintenance fee" question on the
published agent got "I can open a service case to have a specialist review it. Would you like me to do that?" The
offer was not approved, so no case was created.

Reference links and `sf agent preview`: preview replies show "Your reference is case 00014417." without the link, but
the agent did write the link. In the preview trace, the model's response has
`[case 00014417](/lightning/r/Case/…/view)`, and the platform's `PlannerResponseStep` returns it without the link. The
Agent API, which the Memory tab uses (streaming with `Text` and `LightningChunk` chunks), keeps it: the same request on the
published v19 replied "Your reference is [case 00014419](/lightning/r/Case/500iw00000AnxsPAAR/view)." Check links on the
Memory tab or through the Agent API, not in preview. The test case 00014419 and its memories were deleted.
