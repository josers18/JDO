# Agent Memory reference

Agent Memory is the product name for what this folder calls ACE (Agentic Context Engine). It has two halves: **context packs** (live data pulled from Data 360 on demand) and **memory** (facts, preferences and summaries learned from conversations). This page records what the official guide says, what we verified in `jdo-gj9q5q`, and the gaps. Read pages 1 and 2 before building a pack that an agent will actually use.

Source: [Agent Memory guide](https://developer.salesforce.com/docs/data/agentic-memory-context/guide/agentic-memory-context-home.html) and its API reference, read 2026-12-17. The pages are JavaScript-rendered, so plain `curl` returns a shell.

## 1. A pack does nothing until an agent uses it

A pack is usable only when it is **Active** and **associated with a registered agent** (Agent Memory app, Agents, Context Packs tab). Activation and association are separate steps.

Status in `jdo-gj9q5q` on 2026-12-17:

| Item | State |
|---|---|
| Our 19 packs | Active, associated with `Customer_Context_Agent` (verified 2026-12-17) |
| `ConversationStarter_default` | System starter pack, associated with `Search Agent Context` and `Customer_Context_Agent` |
| Registered agent `Customer_Context_Agent` | `ENTERPRISE_AGENT`, ACTIVE, memory generation **on**, subscribed to `Wealth_Risk_Signal`, 20 associated packs (19 plus the starter). Connectivity: [AGENT_MEMORY_CONNECTIVITY.md](AGENT_MEMORY_CONNECTIVITY.md) |
| Registered agent `Search Agent Context` | `USER_AGENT`, ACTIVE, memory generation off, starter pack only |
| Registered agent `Cumulus_Assistant_Memory` | ACTIVE, profile DMO `UnifiedIndividual__dlm`, memory generation off, **no packs** |
| Custom memory categories | One: `Wealth_Risk_Signal` (created 2026-12-17; curation prompt active; subscribed by `Customer_Context_Agent`; see section 6) |

### Agent Configuration API (Connect REST, v66+; association v68)

| Call | Path |
|---|---|
| List agents | `GET /ssot/agentic/agents` (`limit` 1 to 200, `offset`, `filters`, `orderBy`) |
| Get / delete agent | `GET` / `DELETE /ssot/agentic/agent/{agentIdOrApiName}` (singular `agent`; `…/agents/{id}` is `NOT_FOUND`) |
| Create agent | `POST /ssot/agentic/agent`, body `{dataspaceName, label, name, configuration:{profileDmos:[{name, associatedDataGraph?}], contextDataSources:{dataGraphs:[{name}]}}}`. 409 if the name exists |
| Read associations | `GET /ssot/agentic/agent/{id}/context-pack-definition-associations` |
| Replace associations | `PUT` the same path, body `{contextPackNames:[…], initialContextPack}`. Omitted packs are removed. `initialContextPack` must be in the list |
| Validate / activate a pack | `POST /ssot/agentic/context-pack-definitions/{name}/actions/validate` and `/actions/activate`. **Not used here: the owner does these in the UI** |

**The profile DMO must match the agent.** A PUT is rejected, and nothing changes, if a pack's profile DMO doesn't match. A user agent, or an agent without an `agentType`, accepts only packs for the User DMO. An enterprise agent accepts packs for its unified individual DMO, or for Individual if it has no unified DMO. Packs with no profile DMO (the system starter) fit any agent.

**Consequence for our 19 packs (all `ssot__Individual__dlm`):** they need an **Enterprise Agent**. The create call has no `agentType` field, and an agent created through it comes back `USER_AGENT` with `isMemoryGenerationEnabled` false. Tested 2026-12-17: an agent `ACE_Customer_Agent` created with profile DMO `ssot__Individual__dlm` was `USER_AGENT`, and the association PUT failed with `INVALID_API_INPUT` ("These context packs don't match the agent's profile DMO (the User DMO, such as ssot__User__dlm)") for all 19 packs. The test agent was deleted (204). Neither existing agent can take them: `Search Agent Context` is a `USER_AGENT`, and `Cumulus_Assistant_Memory` has no `agentType` and its detail call fails with "Agent Context not found".

**So the Enterprise Agent had to be registered in the UI** (Agent Memory app, Agents, Register; Agent Type = Enterprise Agent; User Profile Object = Individual or Unified Individual). That is done: `Customer_Context_Agent`, and its 19 packs are associated (verified 2026-12-17). Connectivity and the token flow are in [AGENT_MEMORY_CONNECTIVITY.md](AGENT_MEMORY_CONNECTIVITY.md).

List categories with `GET /services/data/v68.0/ssot/agentic/memory-category`. Registering or associating changes org state, so do it only when the owner says so. Associating **replaces the agent's whole list**, so send the existing packs too.

## 2. Audience decides who a pack serves

An LLM reads the pack's **Purpose** to set the audience:

| Purpose says | Audience | Agent type |
|---|---|---|
| customer, member, consumer, patient | Customers (Individual or Unified Individual) | Enterprise Agent |
| employee | Employees (User records) | User Agent |
| Only an internal role ("advisor", "relationship manager") | Not reliably employees | Unclear defaults to customers |

A request for the wrong audience returns 404. The pack API returns no audience field, so the setting can't be read back.

Our 19 Purposes all name an internal agent role ("wealth advisor agent", "service agent", "relationship manager agent") and none said "employee". Only `Retail_Client_Context` said "customer". Because the packs use the Individual profile DMO and can only attach to an Enterprise Agent (section 1), the intended audience is customers. On 2026-12-17 the other 18 Purposes got a closing sentence, "The audience is customers: clients and prospects, not employees." These were PUT as drafts. **Each of the 18 is Active at its old text, with the new text pending as a draft, until the owner re-runs Check for Matching Data and activates.** The `packs/*.md` exports hold the pending text. If a pack should serve employees, say "employee" in the Purpose and use a User Agent with a User-profile pack.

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

A throwaway Draft (`Zz_Profile_Test`, profile DMO `ssot__Individual__dlm`) with `- account_id {profile}: …` was **accepted by POST** (Draft, version 1). It was deleted (204) and never checked or activated. POST only stores the text. `INVALID_PARAM_BINDING` came from the wizard check on an earlier pack: "Profile parameters must bind the selected profile identity; unified ids require the selected unified DMO id or its identity bridge's UnifiedRecordId__c." So `{profile}` must carry the profile DMO's identity (an Individual id, or a Unified Individual id via `UnifiedRecordId__c`), not a CRM Account id. That makes it unsuitable for our account-keyed packs. A pack keyed on an Individual id could use it. `Profile_Binding_Test` (Draft, v1) tests that: parameter `individual_id {profile}`, one need `customerName` from `ssot__Individual__dlm` (`ssot__Id__c`, `ssot__FirstName__c`, `ssot__LastName__c`, verified filled on 178,661 of 178,794 rows). **It is waiting for the owner to run Check for Matching Data.** If it reads Ready, `{profile}` works on an Individual id. Then delete the pack (it is a test).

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
- An agent registered through the API has `isMemoryGenerationEnabled` false. One registered in the UI has it on. Of the agents here, `Customer_Context_Agent` (UI-registered) has it on. The other two have it off.

## 6. Memory

- **Episodic** memory is conversation summaries. **Semantic** memory is profile facts and preferences. Preferences decay and carry confidence 0.0 to 1.0; inferred ones are capped at 0.75.
- Extraction triggers: size (about 50% of the LLM window), time, and session close.
- Memory APIs write with the tag `USER_API`, and an API write cancels an active extraction batch.
- **Custom memory categories**: up to 10 per data space, each with a curation prompt and agent subscriptions. Connect REST `/services/data/v68.0/ssot/agentic/memory-category` (and `/prompts`), scope `cdp_api`, PUT for updates.
  - Create: `POST` with `memoryCategoryName` (letters, numbers, underscores; starts with a letter; no trailing or double underscore; no `sys_` prefix), `label` (1 to 80), `decayDurationSeconds` (0 or more; 0 for DURABLE) and optional `lifetime` (`DECAYING` default or `DURABLE`), `dataspaceName`, `description`. Name, lifetime and decay can't change afterwards. Don't send `status` (400). Returns 201 and the category is `ACTIVE` once provisioned.
  - A category does nothing until a curation prompt (`POST …/memory-category/prompts` with `label` without spaces, `dataspaceName`, `promptContent`) is associated with it and activated, and an agent subscribes. Both are now in place for `Wealth_Risk_Signal`: prompt `Wealth_Risk_Signal_Curation` (active), and `Customer_Context_Agent` subscribed with memory generation on. Extraction was verified: a closed conversation produced a memory in about 2 minutes. Connectivity details are in [AGENT_MEMORY_CONNECTIVITY.md](AGENT_MEMORY_CONNECTIVITY.md).
  - Created 2026-12-17: `Wealth_Risk_Signal` (DECAYING, 90 days = 7,776,000 s), the docs' own "Risk Signal" example. Delete with `DELETE …/memory-category/{name}` if unwanted. Other candidates: a commercial covenant concern, a service escalation preference.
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

1. Re-run Check for Matching Data on the 18 packs with pending Purpose drafts, and activate.
2. Run Check for Matching Data on `Profile_Binding_Test`, then delete it.
3. Decide whether to reword `Wealth_Risk_Signal_Curation`. Its stored text has HTML-encoded quotes; whether that matters is untested. Changing it needs approval.
4. Done 2026-12-17: the Enterprise Agent is registered and the packs are associated (section 1). The curation prompt is active and `Customer_Context_Agent` is subscribed.
