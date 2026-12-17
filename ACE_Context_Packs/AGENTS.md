# AGENTS.md — ACE_Context_Packs

Context for AI agents working on the **ACE context packs** in storm org `jdo-gj9q5q` (dataspace `default`). Start with [README.md](README.md); the full routine is [docs/CREATING_A_PACK.md](docs/CREATING_A_PACK.md).

# Product context

A context pack is markdown that declares the data an agent may pull as named needs. Data 360 matches each need to a DMO and compiles it to SQL. 19 packs exist, all Active. The org is the source of truth; `packs/*.md` are exports.

# Tech stack

- Connect REST `/services/data/v68.0/ssot/agentic/context-pack-definitions` and `/ssot/query-sql`, called with `sf api request rest`.
- Python 3.11+ stdlib helpers in `tools/` (run with `python3 -I`). No Apex, LWC or `sfdx-project.json`.

# Commands

- Profile a DMO: `python3 -I tools/prof.py ssot__Case__dlm`.
- Run SQL: import `sql` from `tools/q.py`, or `sf api request rest /services/data/v68.0/ssot/query-sql --method POST --body '{"sql":"…"}' --target-org jdo-gj9q5q`.
- Create: POST the JSON `{name,label,dataspaceName,rawContentType:"Markdown",rawContent,profileDmo}`. Update: PUT `…/<name>` with the same body.
- Read: `GET …/<name>?dataspaceName=default`.
- Delete: `curl -X DELETE` with a token from `sf org auth show-access-token --target-org jdo-gj9q5q --no-prompt`. `sf api request rest` can't send a bodiless DELETE.

# Conventions

- **Never validate or activate a pack through the API** unless the owner explicitly says so. Create and PUT Drafts; the owner runs **Check for Matching Data** and activates in the UI.
- Verify physical columns and the join to the Account id before writing any need. See [TESTING_AND_VALIDATION.md](docs/TESTING_AND_VALIDATION.md).
- Profile DMO is always `ssot__Individual__dlm`. `UnifiedIndividual__dlm` collapses the compile to one failed `document` need.
- No `{profile}` annotation on account-keyed parameters. POST accepts it, but the wizard check failed with `INVALID_PARAM_BINDING` on it earlier.
- Say who the audience is in the Purpose ("customer", "client" or "employee"). An internal role alone doesn't set it. See [docs/AGENT_MEMORY_REFERENCE.md](docs/AGENT_MEMORY_REFERENCE.md#2-audience-decides-who-a-pack-serves).
- At most 20 needs per pack.
- `agent` create through the API makes a `USER_AGENT`, which rejects Individual-profile packs. Register Enterprise Agents in the UI. `PUT …/context-pack-definition-associations` replaces the whole list and fails atomically on a profile mismatch.
- Never register an agent, associate a pack, or deregister an agent without the owner's say-so. Deregistering deletes memories irreversibly.
- Keep every existing field mapping unchanged. Show the plan before touching mappings; map a field before creating its relationship.
- `name` and `profileDmo` can't change after creation. To rename, create a new pack and delete the old one after listing both ids.
- Never print access tokens.

# Common mistakes

- Trusting DMO field lists. Columns can exist with no physical data (`WAII_ERROR` 500). Count them first.
- Counting empty strings as filled. Check `col <> ''`.
- Filtering on a flag column with nulls (`ssot__IsClosed__c`). Filter on stage text.
- Unqualified columns in a join need.
- Treating Active as done. A pack is readable only once it is associated with a registered agent. All 19 are associated with `Customer_Context_Agent` as of 2026-12-17; check the association after any change.
- Assuming PUT on an Active pack changes the live pack. It stores `draftRawContent` and bumps the version; the owner must re-check and activate.
- Querying a DMO fed by a dead federated DLO. Check each DLO's `COUNT(*)` before blaming the pack.
- `sf org display --json` returns control characters and `[REDACTED]` tokens; use `show-access-token` and extract with `grep -Eo '00D[A-Za-z0-9!._-]+'`.

# Related docs

[docs/AGENT_MEMORY_REFERENCE.md](docs/AGENT_MEMORY_REFERENCE.md) · [docs/AGENT_MEMORY_CONNECTIVITY.md](docs/AGENT_MEMORY_CONNECTIVITY.md) · [docs/PACK_CATALOG.md](docs/PACK_CATALOG.md) · [docs/DATA_SOURCES_AND_GAPS.md](docs/DATA_SOURCES_AND_GAPS.md) · [docs/PACK_TEMPLATE.md](docs/PACK_TEMPLATE.md) · [../docs/INDEX.md](../docs/INDEX.md) · [../Semantic_Models/AGENTS.md](../Semantic_Models/AGENTS.md) (sibling REST-driven Data 360 project)
