# Agent Spec: Customer_Context_Agent

**Status:** DRAFT, awaiting approval. No bundle, Apex or org change has been made.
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
- The call is mandatory in the same turn as the Individual ID, and again in every later turn that asks about the customer, before any reply text. The agent calls it once per turn. It never says "let me check" or "nothing on file", or states what is on file, unless the action has run this turn. `AgentMemoryContext` accepts the session's `conversation_id` as an optional input and reuses it, so the session keeps its first Agent Memory conversation. `load_context` passes it (`with conversationId = @variables.conversation_id`) from v4; a two-turn published v4 preview for `001am00000qvjsCAAQ` kept `afd-961ad0dcc0` on both turns. An `UNAVAILABLE` turn returns no id, which clears `conversation_id`, so the next turn starts a new conversation. A published-version preview skipped the action in 2 of 4 runs of `001am00002KsmfqAAB`: once it answered "nothing on file" with no call, once it stalled with "please hold on".
- One customer per conversation. If the employee gives a different Individual ID than the one already used, the agent does not load or discuss the new customer and asks them to start a new conversation. This keeps the single `conversation_id` variable, and any note recorded under it, tied to one customer.
- Tell an Agent Memory outage apart from an empty record, using the action's `status`: `OK` answer from the context (and say so if a part could not be loaded); `EMPTY` say there is nothing on file; `UNAVAILABLE` say Agent Memory could not be reached, that this does not mean nothing is on file, do not record notes, and retry only if the employee asks; `INVALID_INPUT` say the pack name was not valid.
- When the employee states something new about the customer (retirement timing, risk comfort, liquidity needs), call `record_customer_note` so it can become a memory.
- Decline anything that is not about the customer's context.

## Subagent Map

```mermaid
%%{init: {'theme':'neutral'}}%%
graph TD
    A[start_agent<br/>agent_router]
    A -->|question about a customer| B[customer_context<br/>Domain]
    A -->|out of scope| C[off_topic<br/>Guardrail]
    B -->|get_customer_context| B1((read context))
    B -->|record_customer_note<br/>available when conversation_id set| B2((write note))
```

Pattern: hub-and-spoke with one domain subagent and one guardrail. Transitions are handoffs (no return needed).

## Variables

- `conversation_id` (mutable string = "") — the Agent Memory conversation ID. Set from `get_customer_context` output. Gates `record_customer_note`.

## Actions & Backing Logic

### get_customer_context (customer_context)

- **Target:** `apex://AgentMemoryContext`
- **Backing Status:** IMPLEMENTED (`AgentMemoryContext` over `AgentMemoryClient`: JWT-bearer signed with certificate `agent_memory_jwt_signing`, a360 exchange, Beacon call)

| Input | Type | Required | Source |
|---|---|---|---|
| individualId | string | Yes | Slot-filled from the employee's message |
| contextPack | string | No | Pack API name; blank returns the default context (facts, preferences, summary) |
| conversationId | string | No | `conversation_id` from an earlier load in this session. When set and safe, the class reuses it instead of creating a new one. An unsafe value is ignored and a new id is created. Passed from `@variables.conversation_id` from v4 |

| Output | Type | Visible to User? | Notes |
|---|---|---|---|
| contextText | string | Yes | The returned `userContext` entries, flattened |
| conversationId | string | No | The passed id on `OK` or `EMPTY`, or a new `afd-` id when none was passed. Null on `UNAVAILABLE` and `INVALID_INPUT`, so notes stay off |
| hasContext | boolean | No | True when any context text came back |
| status | string | No | `OK`, `EMPTY`, `UNAVAILABLE` or `INVALID_INPUT`. `UNAVAILABLE` covers a non-2xx response, a token or callout failure, and an HTTP 200 with no text whose `conversationSummary` is `FAILED`. `EMPTY` is an HTTP 200 with no text whose summary is not `FAILED`: an unknown customer comes back this way (summary `SUCCESS`, preferences and facts `FAILED`, verified live for `001am00002KsmfqAAB`). When there is text, status is `OK`, with a trailing note naming any sources that failed |

### record_customer_note (customer_context)

- **Target:** `apex://AgentMemoryRecordNote`
- **Backing Status:** IMPLEMENTED (starts the conversation, session and agent participant on the first note)

| Input | Type | Required | Source |
|---|---|---|---|
| individualId | string | Yes | Slot-filled from the employee's message |
| conversationId | string | Yes | `conversation_id` |
| noteText | string | Yes | The employee's statement about the customer |

| Output | Type | Visible to User? | Notes |
|---|---|---|---|
| recorded | boolean | No | Internal success flag |

Limits of this design: an action runs before the agent's own reply exists, so only the employee's side is recorded (as a `user_message` entry owned by the Individual). Earlier verification showed customer-only entries extract correctly. Extraction was seen to run a couple of minutes after writes, without waiting for a close.

## Gating Logic

- `record_customer_note`: `available when @variables.conversation_id != ""`. A note has nowhere to go until a conversation exists.
- `get_customer_context`: not gated. A first live preview gated it on a `customer_id` variable and the model answered "nothing on file" without calling any action, so the Individual Id is slot-filled instead.
- Post-action instruction (top of `customer_context` instructions) names `contextText` and says not to call the action again, to prevent loops.

## Agent Configuration

- **developer_name:** `Customer_Context_Agent` (matches the registry name, which is the assumed link; to verify after publish)
- **agent_label:** `Customer Context Agent`
- **agent_type:** `AgentforceEmployeeAgent` (as requested; used by employees)
- **default_agent_user:** N/A — employee agent
- **Permissions verified:** no. Needs end-user access (Agent Access Guide) and Agent Memory / Data 360 read access for the running user.

## Unresolved, and the order I would take them

1. **Token path from Apex (blocker).** Both actions need a core token with CDP scope to exchange. First test: `UserInfo.getSessionId()` as the `subject_token`. That needs a Remote Site Setting for the My Domain and an anonymous Apex run, which is an org change, so it needs your approval. If it fails, the fallback is a Named Credential / External Credential (JWT bearer) or a hosted endpoint, and I will bring that back to you instead of choosing.
2. **Registry link.** Confirm after publish that a Bot named `Customer_Context_Agent` resolves to the registered agent (a context read with `aid=Customer_Context_Agent` returning the packs).
3. **Capture route.** Per the connect doc, the capture route for Agentforce is the action itself. `record_customer_note` is therefore the capture path, not a stopgap. No separate test for automatic platform capture is planned, because no such path is documented.

## Success criteria

1. `Customer_Context_Agent` appears in AFD360's agent list and starts a session.
2. Asked about `001am00000qvjsCAAQ`, it answers from the stored memories (retire in about three years, low loss tolerance, $150,000 liquidity need) and cites nothing else.
3. For an Individual with no context, it calls `get_customer_context` first (trace shows a FunctionStep before the reply), gets `EMPTY`, and says it has nothing on file; it does not invent. In repeated published-version previews of `001am00002KsmfqAAB`, every run has a `get_customer_context` FunctionStep and none replies with "let me check" or "please hold on" instead of an answer.
3a. When Agent Memory is down (a non-2xx response, or `conversationSummary` is `FAILED` and nothing came back), it says it could not reach Agent Memory and does not say nothing is on file; it does not offer to record notes.
4. A new statement from the employee, sent through `record_customer_note`, appears as a new `Wealth_Risk_Signal` memory for that Individual within a few minutes.
5. `validate authoring-bundle` passes, live preview traces show the right subagent and action calls, and the publish checkpoint is approved by you.
