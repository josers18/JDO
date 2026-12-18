# Agent Spec: Customer_Context_Agent

**Status:** Option B is published as v7 and active (approved 2026-12-18; v6, the earlier model-called design, is now inactive). The bundle is committed to PR #262 and compiles. A published-version preview passed (see the evidence in Behavioral Intent). No Apex change is part of option B.
**Target org:** `jdo-gj9q5q` (finsdc3). The CLI default `target-org` is `jdo-0pz8au`, so every `sf` command must pass `--target-org jdo-gj9q5q`.
**Home:** `AFD360_Utilities/salesforce/` (same project as `AFD360_HXL_Agent`).

## Purpose & Scope

A small employee agent for relationship managers. Given a customer's Individual ID, it reads that customer's Agent Memory context (facts, preferences, summary, and the packs associated with the registered agent `Customer_Context_Agent`) and answers questions from it. It records what the employee says about the customer so Agent Memory can extract new memories. It is chat-able through AFD360's existing Agent API chat.

## What the docs support (read this before approving)

- The registered agent `Customer_Context_Agent` (ENTERPRISE_AGENT, `ssot__Individual__dlm`, memory on, 20 packs, subscribed to `Wealth_Risk_Signal`) exists in the Agent Memory registry. There is **no Bot** behind it today.
- The Salesforce doc for connecting agents ("Ways to Connect an Agent to Agent Memory", https://developer.salesforce.com/docs/data/agentic-memory-context/guide/ace-ways-to-connect-agent.html) lists the **Agentforce path as the Agent Memory REST API, called from an Apex, Flow or External Services action**. That action both gets context and sends conversations. The page says "your code controls when the agent gets context and when it sends conversations." No automatic, native capture path for Agentforce is documented, so this spec does not promise one.
- The Data 360 MCP server connection (for Claude or ChatGPT) does **not** send conversations to Agent Memory. It is not a route for this agent.
- Reads and writes both need a core token exchanged at `{myDomain}/services/a360/token` (`aid` = agent API name, `xid` = Individual ID), then calls to the Beacon host. See `AGENT_MEMORY_CONNECTIVITY.md`.
- An employee agent runs as the logged-in employee, not as the customer. The Individual therefore comes from the conversation (a variable), not from the session.

## Behavioral Intent

- Ask for the customer's Individual ID if the employee has not given one. Never guess one.
- Before answering a question about the customer, call `get_customer_context`. Answer only from what it returns; do not invent facts, figures or preferences.
- **Option B (published as v7, active) replaces the model-called load.** The Individual ID is saved once in `individual_id` by a router action (`set_customer`). Then `get_customer_context` runs in `before_reasoning` on every turn where `individual_id` is set, and the reply instructions inject `context_text` according to `context_status`. The model cannot skip the call, and there is no `load_context` action. The bullets below that say the model "must call" the action describe v4 to v6 only.
  Option B evidence (local preview, `001am00002KsmfqAAB`, three turns per run): 9 of 9 turns had exactly one `get_customer_context` FunctionStep, and `individual_id` was captured on turn 1. The note path on `001am00000qvjsCAAQ` recorded one note with ids taken from the variables. The note on turn 3 was not recorded: that turn included a health detail, which the agent declined. A forced outage (unsafe Individual Id `001am00002Ksmf!q`) returned `UNAVAILABLE` on all three turns, and `record_customer_note` was gated off (0 calls). **Published v7 (preview with `--api-name`, 2026-12-18):** 3 sessions, 9 turns, every customer turn had exactly one `get_customer_context` FunctionStep. `001am00000qvjsCAAQ` answered from context (preferences, retirement in about three years), and an off-topic question routed to `off_topic` with no load. `001am00002KsmfqAAB` returned `EMPTY` on 3 of 3 turns and the agent said nothing was on file. The unsafe Id `001am00002Ksmf!q` returned `UNAVAILABLE` on 3 of 3 turns; the agent said it could not tell what was on file, and the note request was refused with no `record_customer_note` call (1 FunctionStep that turn, the load). **Published v7 note (session `01a28abb-1580-71c0-b7f1-90c621d6daa9`, 2026-12-18):** on `001am00000qvjsCAAQ`, turn 1 loaded context (`individual_id` set, `conversation_id` = `afd-0e92ced614`, status `OK`); turn 2 ran `get_customer_context` in `before_reasoning` with the same ids, then `record_customer_note` with `individualId` and `conversationId` taken from the variables and only `noteText` supplied by the model. The action returned `recorded: true`. The conversation read back through AFD360 holds that one `user_message` entry. Only one note was recorded in published previews. **Not yet tested:** recovery after an outage. Small samples; these are not reliability numbers.
- The call is mandatory in the same turn as the Individual ID, and again in every later turn that asks about the customer, before any reply text. (v4 to v6 design.) The agent calls it once per turn. It never says "let me check" or "nothing on file", or states what is on file, unless the action has run this turn. `AgentMemoryContext` accepts the session's `conversation_id` as an optional input and reuses it, so the session keeps its first Agent Memory conversation. `load_context` passes it (`with conversationId = @variables.conversation_id`) from v4; a two-turn published v4 preview for `001am00000qvjsCAAQ` kept `afd-961ad0dcc0` on both turns. `conversation_id` is set from every load's output, with no condition in the agent: a conditional `set` under the action never ran in preview, so it was dropped. The id survives an outage because the Apex returns the id it was passed on `UNAVAILABLE` and `INVALID_INPUT` (null if none was passed or it was unsafe, never a new one). So an outage turn writes the same id back, and the next working load continues the same conversation. Notes stay off while the latest load is `UNAVAILABLE`. **Ordering:** when one message both asks about the customer and states something new, the agent calls `load_context` first, waits for its status, and records the note only after `OK` or `EMPTY`. It never calls `note` in the same step as `load_context`. Without this line a preview recorded a real note in the same step as a failing load. **Retry:** a status applies only to the call that returned it, so an earlier `UNAVAILABLE` or `INVALID_INPUT` does not carry over and every new question about the customer calls `load_context` again. Preview evidence on the local bundle with the unknown customer `001am00002KsmfqAAB` (outage forced by a nonexistent pack in turn 2): with the ordering line alone, turn 3 skipped the load in 3 of 4 runs; with the "status applies only to the call that returned it" line, 1 of 3; with the `UNAVAILABLE` wording also changed to just offer a retry, 0 of 3. These are small samples. A published-version preview skipped the action in 2 of 4 runs of `001am00002KsmfqAAB`: once it answered "nothing on file" with no call, once it stalled with "please hold on".
- One customer per conversation. If the employee gives a different Individual ID than the one already used, the agent does not load or discuss the new customer and asks them to start a new conversation. This keeps the single `conversation_id` variable, and any note recorded under it, tied to one customer.
- Tell an Agent Memory outage apart from an empty record, using the action's `status`: `OK` answer from the context (and say so if a part could not be loaded); `EMPTY` say there is nothing on file; `UNAVAILABLE` say Agent Memory could not be reached, that this does not mean nothing is on file, do not record notes, and offer to try again (the next question about the customer reloads anyway); `INVALID_INPUT` say the pack name was not valid.
- When the employee states something new about the customer (retirement timing, risk comfort, liquidity needs), call `record_customer_note` so it can become a memory. After a note is recorded, the agent tells the employee it was recorded and that it becomes part of the customer's memory. A note that is not recorded is reported as not recorded.
- Never record account numbers, card numbers, government ids, passwords, or anything about a person's health, religion or ethnicity. The agent does not pass those to `record_customer_note`, even when the employee shares them. This rule is in the agent instructions only; the Apex stores whatever `noteText` it receives.
- Decline anything that is not about the customer's context.

## Subagent Map

```mermaid
%%{init: {'theme':'neutral'}}%%
graph TD
    A[start_agent<br/>agent_router]
    A -->|set_customer<br/>available when individual_id is empty| A1((save individual_id))
    A -->|question about a customer| B[customer_context<br/>Domain]
    A -->|out of scope| C[off_topic<br/>Guardrail]
    B -->|before_reasoning every turn<br/>when individual_id is set| B1((get_customer_context))
    B -->|record_customer_note<br/>available when individual_id and conversation_id set<br/>and context_status not UNAVAILABLE| B2((write note))
    B -->|back<br/>no customer yet, or a new Individual Id to save| A
```

Pattern: hub-and-spoke with one domain subagent and one guardrail. Transitions are handoffs, and `back` returns to the router. In option B the context load is a `before_reasoning` step that runs every turn once `individual_id` is saved, not an action the model chooses to call.

## Variables

- `individual_id` (mutable string = "") — the Individual Id of the one customer this conversation is about. Set once by the router action `set_customer` (model slot-fill from the employee's message). Drives the `before_reasoning` load, the reply branches, and the `record_customer_note` gate. `set_customer` is available only while it is empty, so it cannot be changed in the conversation.
- `conversation_id` (mutable string = "") — the Agent Memory conversation ID. Set from `get_customer_context` output on every load. On `UNAVAILABLE` and `INVALID_INPUT` the Apex returns the id that was passed in, so an outage keeps the existing id. Gates `record_customer_note`.
- `context_status` (mutable string = "") — the status of the latest `get_customer_context` load. Set on every load. Selects the reply branch, and gates `record_customer_note` off while it is `UNAVAILABLE`.
- `context_text` (mutable string = "") — the `contextText` output of the latest load. The reply instructions inject it only when `context_status` is `OK`.

## Actions & Backing Logic

### get_customer_context (customer_context)

- **Target:** `apex://AgentMemoryContext`
- **Backing Status:** IMPLEMENTED (`AgentMemoryContext` over `AgentMemoryClient`: JWT-bearer signed with certificate `agent_memory_jwt_signing`, a360 exchange, Beacon call)

| Input | Type | Required | Source |
|---|---|---|---|
| individualId | string | Yes | `individual_id` in option B (v4 to v6: slot-filled from the employee's message) |
| contextPack | string | No | Pack API name; blank returns the default context (facts, preferences, summary) |
| conversationId | string | No | `conversation_id` from an earlier load in this session. When set and safe, the class reuses it instead of creating a new one. An unsafe value is ignored and a new id is created. Passed from `@variables.conversation_id` from v4 |

| Output | Type | Visible to User? | Notes |
|---|---|---|---|
| contextText | string | Yes | The returned `userContext` entries, flattened |
| conversationId | string | No | The passed id on `OK` or `EMPTY`, or a new `afd-` id when none was passed. On `UNAVAILABLE` and `INVALID_INPUT` it is the id that was passed in (null if none was passed or it was unsafe), never a new one. Notes are kept off during an outage by the `context_status` gate, not by clearing the id |
| hasContext | boolean | No | True when any context text came back |
| status | string | No | `OK`, `EMPTY`, `UNAVAILABLE` or `INVALID_INPUT`. `UNAVAILABLE` covers a non-2xx response, a token or callout failure, and an HTTP 200 with no text whose `conversationSummary` is `FAILED`. `EMPTY` is an HTTP 200 with no text whose summary is not `FAILED`: an unknown customer comes back this way (summary `SUCCESS`, preferences and facts `FAILED`, verified live for `001am00002KsmfqAAB`). When there is text, status is `OK`, with a trailing note naming any sources that failed |

### record_customer_note (customer_context)

- **Target:** `apex://AgentMemoryRecordNote`
- **Backing Status:** IMPLEMENTED (starts the conversation, session and agent participant on the first note)

| Input | Type | Required | Source |
|---|---|---|---|
| individualId | string | Yes | `individual_id` in option B (v4 to v6: slot-filled from the employee's message) |
| conversationId | string | Yes | `conversation_id` |
| noteText | string | Yes | The employee's statement about the customer |

| Output | Type | Visible to User? | Notes |
|---|---|---|---|
| recorded | boolean | No | Internal success flag |

Limits of this design: an action runs before the agent's own reply exists, so only the employee's side is recorded (as a `user_message` entry owned by the Individual). Earlier verification showed customer-only entries extract correctly. Extraction was seen to run a couple of minutes after writes, without waiting for a close.

## Gating Logic

- `record_customer_note`: `available when @variables.individual_id != "" and @variables.conversation_id != "" and @variables.context_status != "UNAVAILABLE"`. A note needs a saved customer and a conversation to go into, and is not recorded while Agent Memory is down. `individualId` and `conversationId` are bound to the variables (`with individualId = @variables.individual_id`, `with conversationId = @variables.conversation_id`), so the model only fills `noteText`. The gate does not cover `INVALID_INPUT`; the instructions still say not to record after it. A bad pack name does not mean memory is down, so this is a mismatch in strictness, not a leak.
- `get_customer_context`: not gated in option B. It runs in `before_reasoning` whenever `individual_id` is set, so the model cannot skip it. The Individual Id comes from `individual_id`, which the router saves once via `set_customer`. (v4 to v6 gated the action on a `customer_id` variable and the model answered "nothing on file" without calling it, which is why the Individual Id was slot-filled there.)
- Option B has no post-action instruction. Its reply instructions inject `context_text` by `context_status`, so there is no action for the model to call again. The v4 to v6 instruction that named `contextText` and said not to re-call the action was for the model-called design only.
- Content rules are not gates. The "never record" list (account numbers, card numbers, government ids, passwords, health, religion, ethnicity) and the "tell the employee it became memory" confirmation are instruction-only. Nothing in the Apex filters `noteText`. The confirmation depends on the agent reading the `recorded` output, which only the instructions tell it to do. Neither has been exercised by a successful note preview yet.

## Agent Configuration

- **developer_name:** `Customer_Context_Agent` (matches the registry name, which is the assumed link; to verify after publish)
- **agent_label:** `Customer Context Agent`
- **agent_type:** `AgentforceEmployeeAgent` (as requested; used by employees)
- **default_agent_user:** N/A — employee agent
- **Permissions verified:** no. Needs end-user access (Agent Access Guide) and Agent Memory / Data 360 read access for the running user.

## Unresolved, and the order I would take them

Settled:

- **Token path from Apex.** Both actions run through `AgentMemoryClient`: a JWT bearer signed with certificate `agent_memory_jwt_signing`, the a360 exchange, then the Beacon call. Live-action previews load context and record notes with it. The earlier `UserInfo.getSessionId()` idea was not used.
- **Registry link.** `AgentMemoryClient` hardcodes `AGENT_API_NAME = 'Customer_Context_Agent'` as the `aid` and the `agent_id` header, so the link to the registered agent does not depend on a Bot resolving by name.
- **Capture route.** Per the connect doc, the capture route for Agentforce is the action itself. `record_customer_note` is therefore the capture path, not a stopgap. No separate test for automatic platform capture is planned, because no such path is documented.

Still open, in the order I would take them:

1. **Outage recovery.** Not yet tested. Option B cannot force an outage with a nonexistent pack, because the model does not pass `contextPack`. The unsafe Individual Id `001am00002Ksmf!q` forces `UNAVAILABLE` but does not recover, since the Id never becomes valid in that conversation. A test needs a way to make a valid customer fail once, which I would bring back to you rather than add.
2. **Per-customer access check.** Any employee who can use the agent can pass any Individual Id. Nothing checks that the employee may see that customer. The permission set `Agent_Memory_Customer_Context` exists but is assigned to no one.
3. **Test notes in shared memory.** Test notes now sit in the curated profile of `001am00000qvjsCAAQ`: the callback, quarterly-check-in and phone-calls-on-Tuesdays notes from earlier tests, and the Q1 2027 portfolio-review note from v7 (`afd-0e92ced614`). The Tuesday-phone preference contradicts the existing "email only" one. There is no known delete path.
4. **`INVALID_INPUT` is not gated** (see Gating Logic). Instruction-only.
5. **Deployed Apex is not diffed against the branch.**

## Success criteria

1. `Customer_Context_Agent` appears in AFD360's agent list and starts a session.
2. Asked about `001am00000qvjsCAAQ`, it answers from the stored memories (retire in about three years, low loss tolerance, $150,000 liquidity need) and cites nothing else.
3. For an Individual with no context, it calls `get_customer_context` first (trace shows a FunctionStep before the reply), gets `EMPTY`, and says it has nothing on file; it does not invent. In repeated published-version previews of `001am00002KsmfqAAB`, every run has a `get_customer_context` FunctionStep and none replies with "let me check" or "please hold on" instead of an answer.
3a. When Agent Memory is down (a non-2xx response, or `conversationSummary` is `FAILED` and nothing came back), it says it could not reach Agent Memory and does not say nothing is on file; it does not offer to record notes.
4. A new statement from the employee, sent through `record_customer_note`, becomes a curated memory for that Individual within a few minutes, with no conversation close needed. Seen so far: notes written to an ACTIVE, never-closed conversation (`afd-137b2a07e1`, `001am00000qvjsCAAQ`) produced a memory 64 seconds later, and the same fact appeared in `SYS_PROFILE_PREFERENCES`. Not yet confirmed: that a note from the agent's own `record_customer_note` path extracts the same way, and that it lands in the `Wealth_Risk_Signal` pack specifically.
5. `validate authoring-bundle` passes, live preview traces show the right subagent and action calls, and the publish checkpoint is approved by you.
