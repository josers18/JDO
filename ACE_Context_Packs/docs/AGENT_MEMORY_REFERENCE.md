# Agent Memory reference

Agent Memory is the product name for what this folder calls ACE (Agentic Context Engine). It has two halves: **context packs** (live data pulled from Data 360 on demand) and **memory** (facts, preferences and summaries learned from conversations). This page records what the official guide says, what we verified in `jdo-gj9q5q`, and the gaps. Read pages 1 and 2 before building a pack that an agent will actually use.

Source: [Agent Memory guide](https://developer.salesforce.com/docs/data/agentic-memory-context/guide/agentic-memory-context-home.html) and its API reference, read 2026-12-17. The pages are JavaScript-rendered, so plain `curl` returns a shell.

## 1. A pack does nothing until an agent uses it

A pack is usable only when it is **Active** and **associated with a registered agent** (Agent Memory app, Agents, Context Packs tab). Activation and association are separate steps.

Status in `jdo-gj9q5q` on 2026-12-17:

| Item | State |
|---|---|
| Our 19 packs | Active, **0 associated** (`associatedAgents` is empty on every one) |
| `ConversationStarter_default` | System starter pack, associated with `Search Agent Context` |
| Registered agent `Search Agent Context` | `USER_AGENT`, ACTIVE, memory generation off, starter pack only |
| Registered agent `Cumulus_Assistant_Memory` | ACTIVE, profile DMO `UnifiedIndividual__dlm`, memory generation off, **no packs** |
| Custom memory categories | None |

List them with `GET /services/data/v68.0/ssot/agentic/agents` (agents) and `GET /services/data/v68.0/ssot/agentic/memory-category` (categories). `GET …/agents/{id}` returned `NOT_FOUND`. The Connect API spec tag *Agent-Configuration* holds the register and associate operations; they were not read or called.

Registering an agent or associating a pack changes org state. Do it only when the owner says so. Over MCP, associating packs **replaces the agent's whole list**, so send the existing ones too.

## 2. Audience decides who a pack serves

An LLM reads the pack's **Purpose** to set the audience:

| Purpose says | Audience | Agent type |
|---|---|---|
| customer, member, consumer, patient | Customers (Individual or Unified Individual) | Enterprise Agent |
| employee | Employees (User records) | User Agent |
| Only an internal role ("advisor", "relationship manager") | Not reliably employees | Unclear defaults to customers |

A request for the wrong audience returns 404. The pack API returns no audience field, so the setting can't be read back.

Our 19 Purposes all name an internal agent role ("wealth advisor agent", "service agent", "relationship manager agent") and none says "employee". Only `Retail_Client_Context` says "customer". The audience is most likely customers by default, unverified. If a pack should serve employees, say "employee" in the Purpose. If it should serve customers, say "customer" or "client" so it doesn't depend on the default.

## 3. Pack limits and annotations

- Up to **20 data needs** per pack. `Limit:` defaults to 20.
- Pack API name: unique, up to 40 characters. One pack belongs to one data space.
- A response can be partial. Agents should check each entry's status.

| Annotation | Meaning |
|---|---|
| `:name` | Reference a parameter inside a need |
| `Limit: N` | Max rows for a need |
| `{profile}` | After a parameter. At most one per pack. Binds the parameter to the person's Unified Individual id so retrieval spans all linked records |
| `{facts}` `{preferences}` `{summary}` `{messages}` | One memory annotation per need; pull learned memory instead of a DMO |
| `{runtimeFacts}` `{runtimePreferences}` | Runtime variants of facts and preferences |

Agent Memory fills `{profile}` itself only in the **starter** pack. In any other pack the caller passes the value in the request.

### `{profile}` test, 2026-12-17

A throwaway Draft (`Zz_Profile_Test`, profile DMO `ssot__Individual__dlm`) with `- account_id {profile}: …` was **accepted by POST** (Draft, version 1). It was deleted (204) and never checked or activated. POST only stores the text. `INVALID_PARAM_BINDING` came from the wizard check on an earlier pack: "Profile parameters must bind the selected profile identity; unified ids require the selected unified DMO id or its identity bridge's UnifiedRecordId__c." So `{profile}` must carry the profile DMO's identity (an Individual id, or a Unified Individual id via `UnifiedRecordId__c`), not a CRM Account id. That makes it unsuitable for our account-keyed packs. A pack keyed on an Individual id could use it, but that was not tested, and only the owner can run the check.

## 4. Prerequisites for "Check for Matching Data"

Salesforce Catalog, Metadata Knowledge Graph and Semantic Enrichments must be in place. Semantic enrichments are added manually. The stream mappings must put the data in the catalog. The check can take minutes and can time out.

Best practices from the guide that match what compiled for us: one object per need, name the objects and fields, define DMO relationships first, and write "account contact" plus the contact-point objects for contact data.

## 5. Registering an agent

Needs the Data Cloud Architect permission set. Fields: Agent Name, API Name, Agent Type (`USER_AGENT` or `ENTERPRISE_AGENT`), Context Data Space, User Profile Object, Conversation Storage Data Space, optional real-time data graph.

- The agent goes Processing, then Active. Wait a few minutes before conversations.
- **Can't be edited later:** API name, agent type, user profile object, both data spaces.
- Only the default data space is supported, and it may have only one active identity resolution ruleset.
- Deregistering deletes that agent's conversations and memories irreversibly.
- At most 2 additional real-time data graphs per agent (one User-rooted, one Individual or Unified Individual).
- An agent registered through the API has `isMemoryGenerationEnabled` false. One registered in the UI has it on. Both agents here have it off.

## 6. Memory

- **Episodic** memory is conversation summaries. **Semantic** memory is profile facts and preferences. Preferences decay and carry confidence 0.0 to 1.0; inferred ones are capped at 0.75.
- Extraction triggers: size (about 50% of the LLM window), time, and session close.
- Memory APIs write with the tag `USER_API`, and an API write cancels an active extraction batch.
- **Custom memory categories**: up to 10 per data space, each with a curation prompt and agent subscriptions. Names can't start with `sys_`, use letters, numbers and underscores, and name, lifetime and decay are immutable. The endpoint is Connect REST `/services/data/v68.0/ssot/agentic/memory-category` (and `/prompts`), scope `cdp_api`, PUT for updates. The docs' own example is a wealth "Risk Signal". Candidates for this org: a wealth risk signal, a commercial covenant concern, a service escalation preference.
- Conversation lifecycle: create conversation, create session, add participants, add entries, close session, close conversation.
- Curated facts and preferences are shared across agents. Conversation data is scoped to agents that took part.

## 7. Calling it

`GET /api/v1/agentic/context` with a Bearer JWT. JWT claims: `xid` (Individual or User id, mandatory, fails closed) and optional `aid`. Headers `ctx-agent-id` and `ctx-dataspace-ds_name`. Query: `agent_id`, `conversation_id` (required), `owner_id`, `owner_type`, `mode=fast` (the only mode), `latency_sensitivity`, `token_budget`. The response has `contextId`, `sessionId`, `createdAt` and `userContext[]` of `{entry, sourceType}`.

**Gap:** the reference lists no pack-name parameter, although the guide says an agent requests a pack by name. The Update Conversation page still contains a `[TODO]` marker.

Other paths: the Agent Context SDK (Python; LangGraph, Claude Agent SDK, Google ADK, OpenAI Agents SDK, Microsoft Foundry), the REST API, an Agentforce action through Apex, Flow or External Services, and MCP clients. MCP clients don't send conversations automatically.

Standard Data 360 object, field and record-level security applies at read time. Billing is per Get Context call only; pricing isn't announced.

## 8. Data model

Conversation, AI Agent Session, AI Agent Session Participant, AI Agent Interaction Message, AI Agent Interaction Step, AI Agent Message Attachment, AI Agent Session Attachment, and AI Participant Insight (memories and summaries).

Unstructured files reach a pack through an unstructured connector, a UDLO and a search index, then a need. `Product_Knowledge` works this way.

## Open items

1. Which agent should own our packs. `Cumulus_Assistant_Memory` exists with none, but its agent type is not shown in the list output, so audience compatibility is unknown.
2. Whether `{profile}` compiles on an account-keyed parameter.
3. Whether the audience of each pack is customers or employees.
