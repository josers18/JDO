# Agent Memory connectivity

How to reach the registered Enterprise Agent in `jdo-gj9q5q` from code: the two External Client Apps, the token flow, the two API planes, the request headers, and what was verified. The verified state is as of 2026-12-17. Companion to [AGENT_MEMORY_REFERENCE.md](AGENT_MEMORY_REFERENCE.md), which covers what the agent and packs are.

Nothing here contains a consumer key, secret or private key. Those live in `ACE_Context_Packs/.env` (gitignored). The variable names are in [`.env.example`](../.env.example).

## Current state

| Item | State (2026-12-17) |
|---|---|
| Registered agent | `Customer_Context_Agent`, `ENTERPRISE_AGENT`, ACTIVE, `contextDataSpace` `default` |
| Memory generation | **On** |
| Memory categories | `Wealth_Risk_Signal` (subscribed) |
| Curation prompt | `Wealth_Risk_Signal_Curation`, active, associated with `Wealth_Risk_Signal` |
| Associated context packs | 20: the 19 packs plus `ConversationStarter_default` |
| Verified memory extraction | A closed conversation produced a `Wealth_Risk_Signal` memory in about 1.5 to 2 minutes |

## Two External Client Apps

Both apps are External Client Apps (ECA) in `jdo-gj9q5q`.

| App | Flow | Scopes | Used for |
|---|---|---|---|
| `ACE_Enterprise_Agent_Client` | Client credentials, run as the demo admin user | `Api`, `CDP`, `CDPQuery`, `CDPProfile` | Config reads, context reads, memory reads |
| `ACE_Agent_Memory_JWT` (JWT bearer) | JWT bearer, signed with an RSA private key | `Api`, `CDP`, `CDPIngest`, `CDPProfile`, `CDPQuery`, `RefreshToken`. Policy: Admin Approved Users Are Pre-Authorized, with the `D360AgentAccess` permission set | Anything that writes: ingest, conversations, entries |

Why two apps:

- **Reads work with client credentials.** The Beacon exchange and all reads succeeded with the client-credentials app.
- **Writes need `cdp_ingest_api`.** Without it, Beacon returns 403 `Missing required scopes` on ingest. `CDPIngest` on the JWT app supplies it.
- **The JWT login needs `RefreshToken`.** The JWT login fails without this scope.

### JWT app certificate

The JWT app uses a self-signed certificate (CN `ACE Agent Memory JWT`, valid 365 days from 2026-12-17). The certificate's PEM body is stored in the ECA's global OAuth settings metadata (`ExtlClntAppGlobalOauthSettings`). The matching private key stays on the operator's machine, outside the repo, with mode 600. **Renew before expiry** by generating a new key pair, updating the certificate in the ECA, and pointing `ACE_JWT_PRIVATE_KEY_PATH` at the new key.

## Token flow

Two legs. Leg 2 needs the output of leg 1.

**Leg 1: core token.**

- JWT bearer: POST `https://login.salesforce.com/services/oauth2/token` with
  - `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`
  - `assertion=<RS256 JWT>`
- The assertion claims are `{ iss: <consumer key>, sub: <run-as username>, aud: https://login.salesforce.com, exp: <now + a few minutes> }`, signed RS256 with the private key.
- Client credentials (for reads): POST `<my-domain>/services/oauth2/token` with `grant_type=client_credentials`, `client_id`, `client_secret`.

**Leg 2: Agent Memory (a360) token.** POST `<my-domain>/services/a360/token`, form-encoded:

| Field | Value |
|---|---|
| `grant_type` | `urn:salesforce:grant-type:external:cdp` |
| `subject_token` | the leg-1 access token |
| `subject_token_type` | `urn:ietf:params:oauth:token-type:access_token` |
| `aid` | the agent **API name** (`Customer_Context_Agent`). A record id returns `access_denied`. |
| `xid` | the Individual id for the customer in scope |

The response has `access_token`, `instance_url` and `expires_in`. `instance_url` has **no scheme**, so prepend `https://`. That host is the Beacon runtime host.

Never print either access token. Redact them in logs.

## Two API planes

| Plane | Host | Base path | Used for |
|---|---|---|---|
| Config and admin (Connect) | org My Domain | `/services/data/v68.0/ssot/agentic/...` | Agents, associations, context-pack definitions, memory categories and prompts |
| Runtime (Beacon) | `instance_url` from leg 2 | `/api/v1/agentic/...` | Context, conversations, memories |

The config plane is covered in [AGENT_MEMORY_REFERENCE.md](AGENT_MEMORY_REFERENCE.md#1-a-pack-does-nothing-until-an-agent-uses-it).

## Beacon endpoints

| Call | Method and path |
|---|---|
| Create conversation | `POST /conversations` (returns 201) |
| Create session | `POST /conversations/{cid}/sessions` (returns 201) |
| Add agent participant | `POST /conversations/{cid}/sessions/{sid}/participants` (returns 202) |
| Add entries (customer and agent turns) | `POST /conversations/{cid}/entries` (returns 202) |
| Close session | `POST /conversations/{cid}/sessions/{sid}/close` (returns 202) |
| Close conversation | `POST /conversations/{cid}/close` (returns 202) |
| Get context | `POST /context` (default, or with `context_pack` and `params`) |
| List context packs for the agent | `GET /runtime-context-packs?agentApiName=…` |
| List conversations | `GET /conversations?owner_id=<individual>&owner_type=individual` |
| Read conversation | `GET /conversations/{cid}?scope=all` |
| Read memories | `GET /memory?profile_id=<individual>&profile_type=individual&category=<name>&is_unified=false&include_metadata=true` |

Notes:

- Entries are paired by `interactionId`. Give each entry a timestamp one second after the previous one.
- Reading a category the agent isn't subscribed to returns 403 `Access forbidden`. That is the subscription check, not a token problem.
- Close the session and then the conversation. Closed conversations are the ones that produced memories in the verified run.

## Request headers

Headers depend on the endpoint family:

| Family | Headers |
|---|---|
| Ingest (conversations, entries) | `dataspace: default`, `owner_id: <individual>`, `agent_id: <agent api name>` |
| Context | `ctx-dataspace-ds_name: default`, `agent_id: <agent api name>` |
| Reads | `x-sfdc-dataspace: default`, `agent_id: <agent api name>` |

Each request also needs `Authorization: Bearer <a360 access token>`.

## Verified extraction

On 2026-12-17, a closed conversation produced a `Wealth_Risk_Signal` memory. The memory count went from 1 to 2 in about 2 minutes. The memory described a client who planned to retire in three years and could not tolerate seeing savings decline. The extraction used `Wealth_Risk_Signal_Curation`.

Open question: the curation prompt's stored text has HTML-encoded quotes (`&quot;`, `&#39;`). Whether that affects extraction quality has not been tested. Changing the prompt is a separate, approved step.

## Open items

- Business definitions have no API that we have found. How to set them is not yet confirmed.
- Runtime `{profile}` resolution for Individual-profile packs is unconfirmed. See [AGENT_MEMORY_REFERENCE.md](AGENT_MEMORY_REFERENCE.md#3-pack-limits-and-annotations).
- The AFD360 Memory module, which calls these endpoints, is in an open pull request and is not on `main` yet.
