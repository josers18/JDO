# AFD360_Utilities: Architecture

Local test bench for Agentforce and Data 360 APIs, used by SEs to demo the raw API to customers (see
`../PRODUCT.md`). It runs locally now and is structured to move to Heroku as a single Node process later. The
visual system is in `../DESIGN.md`, and HXL is covered in [hxl.md](hxl.md).

## Decisions

| Area | Decision |
|---|---|
| Runtime | `npm run dev` runs Vite (:5173), which proxies `/api` to Express (:3001), plus the widget sandbox on its own origin (:3002). All of them bind to loopback only. `npm run build && npm start` runs one Express process that serves `web/dist` (the Heroku shape). |
| Stack | Server: Express 5 + TypeScript, run with tsx watch. Web: Vite + React 19 + TypeScript + Tailwind v4. Shared types live in `shared/`. Tests use vitest. |
| Auth to Salesforce | One External Client App per org, using OAuth client credentials. The token is cached per org. On a 401 the app fetches a fresh token and retries, twice: the second retry waits 1.5 s first. All of an org's tokens share one Salesforce session, and right after that session times out (e.g. overnight) a fresh token can still be rejected with `INVALID_JWT_FORMAT`. The same token is used for the Agent API, hosted MCP (`mcp_api` scope), REST, Tooling and SOAP Metadata. The Notebook can use a second, optional **Data Cloud app** per org (opaque tokens, `cdp_api` / `cdp_query_api` / `cdp_profile_api`) because the connector's `/services/a360/token` exchange rejects the Agent API app's JWT tokens. |
| Org storage | `data/orgs.json` (gitignored). Client secrets are AES-256-GCM encrypted with `AFD360_MASTER_KEY` from `.env`, which is generated on first run. Secrets are never sent to the browser. |
| App auth | None while local. **Must be added before any Heroku deploy.** |
| Sessions | One Agent API session per conversation, persisted (session id + next sequenceId) so it survives reloads and restarts. Marked **expired** when the API rejects it; "New session" reconnects. |
| Streaming | Sessions request `chunkTypes: ["Text","LightningChunk"]`. The server normalizes raw stream events into app events and relays them to the browser over SSE. |
| Persistence | `data/conversations/<id>.json` holds metadata, messages and the wire log. `data/hxl-planners/` holds HXL output-type maps. All of `data/` is gitignored. |

## Stream normalization (`server/normalize.ts`)

Verified against the Search Agent (`0Xxam000000thvZCAQ`) and Cumulus Assistant:

- With `LightningChunk`, deltas stream partial JSON for `search__agentMessage` (text) and `search__toolBatch`
  (tools). `Inform.result[]` is authoritative. `Inform.message` is empty, **except** when the result holds only
  action outputs (`copilotActionOutput/*`): then the reply text is in `message`, and it's kept as the first part.
- **Tool trail.** One tool id is reported again with a new description for each step, and the final Inform only
  carries the last state. `steps[]` keeps the full trail, which renders as a checklist.
- **Approvals.** On `Confirm`, the `confirm[]` items include proposals:
  - `copilotActionInput/*` (e.g. UpdateRecordFields);
  - any other item that carries a `toolId` and `recordDetailInput`, such as the Coworker's `search__recordDraft`
    for creating a record.

  Approve sends `{type:"Reply", inReplyToMessageId, reply:[approved items]}`; reject sends `{type:"Cancel"}`.
  Typing a message instead doesn't approve: the proposal is marked "superseded".
  Agent Script actions with `require_user_confirmation` are different: their items
  (`copilotActionInput/<action>_<id>`) carry only the model's inputs and no `toolId`, a Reply ends the turn empty,
  and the action runs on a plain text "yes". So those are answered with `{type:"Text", text:"yes"|"no"}`, and
  approving only some of them counts as "no" (`confirmAnswer` in `shared/confirm.ts`).
- **Failed tool steps.** They arrive only as `status: "error"`. The Agent API sends no error detail, and the card
  says so.

App events: `text-delta`, `tool`, `progress`, `part`, `final`, `end-of-turn`, `session-expired`, `error`, `wire`,
`user-message`.

Tests:
- `test/normalize.test.ts`: recorded streams in `test/fixtures/*.sse`.
- `test/hxl.test.ts`: widget resolver and generated cards.
- Stats, citations and usage tests.
- `test/query.test.ts`, `queryExport.test.ts` and `gridView.test.ts`: catalog, SQL assist, chunk join, export, grid
  sort/filter.
- `test/notebook.test.ts`: URL and body masking of the connector's wire entries (`subject_token` included), turn
  numbering, and output merging.
- `test/notebookStats.test.ts`: cell stats from recorded query responses (next-batch pages folded in, failed
  queries, sign-in time) and grouping by cell.

## Modules (`web/src/`)

- **Chat:**
  - org switcher;
  - conversation sidebar with Today/Earlier groups, a time column, and live/expired/ended dots;
  - agent gallery;
  - session bar;
  - thread of sent and received cards;
  - Ask-page-style tool cards with a step trail;
  - approval cards for updates and creates;
  - HXL cards for action outputs, with widget buttons that send chat messages.
- **Wire panel:** every Salesforce HTTP exchange for the conversation, with timestamps, newest/oldest sort,
  filters, a sent/received split, headers, bodies and stream events. Tokens are masked. Calls can be copied as
  curl or downloaded as JSON.
- **Stats tab** (between Wire and Sources, `shared/turnStats.ts`): for the hovered or latest turn, computed from the
  captured stream with no extra calls. Salesforce processing time (last event `timestamp` minus `originEventId`),
  network overhead (our measured time minus that), time to first text, tool step timings, `isContentSafe`, cited
  source count, and `traceId` / `planId` / `x-request-id` with copy buttons. The API's `metrics` field is always
  empty, so token counts come from Data 360 instead: a **Usage (Data 360)** row queries
  `AiAgentGenerativeAiUsage_std__dlm` by `TelemetryTraceIdentifier__c` (= the turn's `traceId`) and shows total,
  input and output tokens, LLM calls, and calls, input / output and total tokens per model, each with a provider mark (`ProviderIcon.tsx`; OpenAI,
  Anthropic and Gemini marks from LobeHub Icons, MIT). Telemetry lands minutes after the turn; until then the row
  re-checks every 30 s for up to 10 minutes. Each lookup is logged in the Wire tab under the turn it belongs to.
  Below it, **All turns** sums time, Salesforce, network and tokens over the conversation, splits them into input
  and output, breaks them down per model (calls, input / output, total, with provider marks), and lists one row per turn; clicking a row shows that turn above. The wire log is capped at 400 entries, but trimming drops other calls
  before any turn's stream, so no turn's stats are lost.
- **Sources tab** (next to Wire, `shared/citations.ts`): every `citedReferences` item from the conversation's
  Inform messages, as chips grouped by turn. The item shape isn't documented, so each chip shows the first field
  that looks like a title or a link, and expands to the raw item. No finsdc3 agent has returned a citation yet.
- **MCP:** a server-side Streamable HTTP client. It accepts only `https://api.salesforce.com/platform/mcp/v1/...`
  URLs, so the token can't leak. It advertises `io.modelcontextprotocol/ui`. Tools with `_meta.ui.resourceUri`
  render through `@modelcontextprotocol/ext-apps` `AppBridge` in the double-iframe sandbox (:3002, CSP header
  built from the resource's declared domains). Widget-initiated `tools/call` and `resources/read` go through the
  server.
- **Connect REST API** (`web/src/connect/`, `server/connectRoutes.ts`, `shared/connect.ts`). The API rail reads
  the bundled v68.0 operation catalog. Salesforce's OpenAPI path and operation parameters, input schemas
  (including inherited fields), and named request examples drive the forms. Calls use the active org's core
  OAuth token on the server. The server resolves the verb and path from the catalog, validates the inputs,
  encodes the parameters, and requires explicit approval for every non-GET. The response view and Wire
  use the same masked exchange. The initial request version is v67.0 or the operation's minimum, whichever
  is higher. The form allows selecting any version from that minimum through v68.0.
  To refresh the snapshot, capture the Swagger YAML loaded by the [Salesforce reference](https://developer.salesforce.com/docs/data/connectapi/references/spec),
  convert it to OpenAPI JSON, and run `python3 scripts/build_connect_catalog.py spec.json`. The v68.0 source
  contains mojibake quotation marks in some examples. Normalize these before converting the YAML.
  Document AI files: an operation whose body has a `files` array shows a file picker. The form holds the file
  outside the JSON editor and adds `files: [{mimeType, data}]` (base64) when it sends, so `/api/connect` accepts
  20 MB bodies (1 MB elsewhere). `maskBody` shortens long base64 `data` strings so the Wire panel and approval
  preview stay readable. Extract-data returns each file's fields as an HTML-escaped JSON string of
  `{type, value, confidence_score}` nodes; `shared/documentAi.ts` unescapes and unwraps it for the Readable view.
- **Query (Data 360)** (`web/src/query/`, `server/query.ts`):
  - **Catalog.** Built per data space from `/ssot/metadata`, `/ssot/data-graphs/metadata` and `/ssot/search-index`,
    then cached on the server; the reload button refetches it. It covers DMOs, DLOs, calculated insights,
    unified/link objects and search indexes, and each search index records its chunk DMO
    (`chunkDmoDeveloperName`). The object browser colors each type.
  - **SQL** (`SqlEditor.tsx`, `shared/sqlAssist.ts`):
    - Runs through `POST /ssot/query-sql`, with status polling, cancel and paged "load more".
    - The editor has autocomplete from the catalog (Tab accepts), highlighting, and drop insertion that knows
      lists.
    - History is kept per org in `localStorage`.
  - **REST read forms** (`ApiForm.tsx`, built from the catalog):
    - The forms cover data graph, insight, profile and Universal ID.
    - A checkbox multi-select field picker, and filter and order-by builders that know each field's type.
    - A root-record search that fills in the record ID.
    - For Universal ID, the data source and source object dropdowns are filled from the link DMO, with record
      counts. Its record search reads `SourceRecordId__c` from the link DMO, joined to the unified profile for a
      name (`linkSearch`).
  - **Results grid:**
    - Header sort and per-column filters (`shared/gridView.ts`): text it contains, or `>` `>=` `<` `<=` `=` `!=`,
      compared as numbers on number columns and as text elsewhere. Empty values sort last.
    - The CSV/.xlsx export, the JSON view and the record panel (`RecordPanel.tsx`, a collapsible JSON tree) use
      the rows currently shown.
  - **Search indexes.** A bare `SELECT *` over `vector_search` / `hybrid_search` is rewritten by
    `searchWithChunks` to join the chunk DMO on `RecordId__c`, so matches show `Chunk__c` text, best score first.
  - **Wire.** Every Salesforce call goes into the call panel, which can copy it as a body, curl or fetch.
    `:source` is reserved in Data 360 SQL, so named parameters use `:src` / `:obj`.
- **Notebook** (`web/src/notebook/`, `server/notebook.ts`, `python/kernel.py`):
  - **Kernel.** One Python process per org, `.venv/bin/python -I -u python/kernel.py`, started on the module's
    first status call. `npm run notebook:setup` builds `.venv` from `python/requirements.txt`
    (`salesforce-cdp-connector==1.0.20`, pandas, matplotlib); without it the module shows the setup command.
    Cells share one namespace and talk to the server as JSON lines on stdin/stdout (`run`, then `stream`,
    `display`, `error`, `wire` and `done`). Interrupt raises `KeyboardInterrupt`; Restart gives a fresh namespace.
    Saving an org in Admin stops its kernel so the next run picks up new credentials.
  - **Credentials.** The kernel gets the org through env vars (`AFD360_ORG_NAME`, `AFD360_LOGIN_URL`,
    `AFD360_CLIENT_ID`, `AFD360_CLIENT_SECRET`, `AFD360_APP`), using the Data Cloud app when one is saved and the main
    app otherwise. Cells see them as `org`, whose repr never prints the secret.
  - **Outputs.** The last expression displays like Jupyter: DataFrames as HTML tables (pandas' `<style>` is
    stripped so the theme applies), matplotlib figures as PNG, anything else as its repr. stdout and stderr stream
    under the cell.
  - **Wire.** The kernel patches `requests.Session.send`, so every connector call (OAuth token, Data Cloud token
    exchange, revoke, `/api/v2/query` and its batches) is recorded with a label, with query bodies cut to 50 rows.
    The server masks URL params, headers and bodies (`maskUrl`, `maskBody`) and tags each entry with the cell's
    execution count, which the Wire panel highlights for the selected cell. The connector connects lazily, so its
    auth calls land on the first query cell.
  - **Stats** (`shared/notebookStats.ts`, `CellStatsPanel.tsx`). Read from the wire entries the cell already
    recorded, so no extra calls. Per query: `rowCount` (the full total, not the 50 rows kept on the wire), column
    count from `metadata`, pages (`Query next batch` entries fold into the query before them), Data Cloud time
    (`endTime` − `startTime`, nanosecond timestamps truncated to ms), transfer time (our measured time minus Data
    Cloud's), decompressed size (`responseBytes`, set by the kernel), `queryId`, `x-trace-id` and the
    `x-ratelimit-*` headers. Sign-in is the OAuth, token exchange and revoke calls. Each cell shows a one-line
    summary; the Stats tab shows the selected (or latest) cell plus an All cells table that selects a cell when
    clicked. On large results transfer dominates: 20,884 rows took 0.24 s in Data Cloud and 0.34 s to transfer.
  - **Cells** (`CellEditor.tsx`, CodeMirror Python): Shift+Enter runs and moves on, ⌘/Ctrl+Enter runs in place,
    Run all stops at the first error. Code (not outputs) is saved per org in `localStorage`. The starter
    notebook connects, groups `UnifiedssotAccountAcc__dlm` by risk tolerance into `df`, and charts it.
- **Memory** (`web/src/agentMemory/`, `server/agentMemory.ts`, `server/agentMemoryRoutes.ts`, `shared/agentMemory.ts`):
  - **Two planes.** Agent Memory's configuration (agents, packs, categories, prompts) lives on the org's Connect API
    and isn't touched here. This module uses the runtime plane, "Beacon", at the host the token exchange returns.
  - **Tokens.** A JWT-bearer login with the org's Agent Memory app (RS256 assertion signed with its private key),
    then `POST /services/a360/token` with `grant_type=urn:salesforce:grant-type:external:cdp`, the login token as
    `subject_token`, `aid` (the agent's API name; a record id returns `access_denied`) and `xid` (the customer). The
    result's `instance_url` has no scheme. Both tokens are cached server-side per org, agent and customer.
  - **Why a JWT app.** Reads (context, packs, conversations, memories) work with any Data Cloud scope, but writes
    return 403 "Missing required scopes" without `cdp_ingest_api`. The JWT login also fails without the
    `refresh_token` scope. The Agent API app can't be reused: the exchange rejects its JWT-format tokens.
  - **Endpoints.** Under `/api/v1/agentic`: `POST /context` (default, or a pack with `context_pack` and `params`),
    `GET /runtime-context-packs`, `POST /conversations`, `/conversations/{id}/sessions`, `.../participants`,
    `/entries` and `/close`, `GET /conversations` and `/conversations/{id}`, `GET /memory`. The headers differ per
    family: ingest uses `dataspace`, `owner_id` and `agent_id`, context uses `ctx-dataspace-ds_name` and `agent_id`,
    reads use `x-sfdc-dataspace` and `agent_id`.
  - **Writes.** The Memory tab doesn't write to Beacon itself. It sends the customer's words to the agent through
    the Chat routes (`/api/conversations`), and the agent's own actions read context and record notes. The session
    starts with `individual_id` and `customer_first_name` variables (`sessionVariables`), and the tab sends the hidden
    `[conversation started]` (`GREETING`), which v16 answers with "Hi <first name>, welcome to Cumulus Bank". The
    thread hides that message, Steps and All calls title its group "Conversation started", and Timeline columns, turn
    numbers and the Turns KPI skip it (`greetingTurn`, `shownTurn`, `wireKpis`). The `/send` and `/close`
    routes remain for direct calls (four calls to start, two to close, `approved: true` required).
  - **Actions the customer approves.** `Customer_Context_Agent` has five request actions (travel notice, dispute,
    case update, alerts, advisor review), all backed by `AgentCustomerRequest` and all behind
    `require_user_confirmation`, so the tab shows the approval card. After a successful one, the agent's
    instructions record its `noteText` as a memory note with a deterministic `run`, not by asking the model. Each
    action has its own progress message, which `actionLabel` in `shared/memoryDemo.ts` turns into the Turn chip
    ("Updated your case").
  - **Which pack it read.** Since v15 each context pack has its own action with a customer-worded progress message
    ("Checking your cases…"). `PACK_STEPS` in `shared/memoryDemo.ts` maps it to the pack (`Service_Case_Context`,
    `Financial_Accounts_Context`, `Transaction_Activity_Context`, `Contact_Points_Context`, `Wealth_Client_Context`,
    `Client_Goals_Context`) and the step title. The plain context load is "Read what they said before".
  - **Steps and Timeline.** `shared/memoryStory.ts` turns a conversation's messages and wire into per-turn stories
    (steps with durations, the approval, whether a note was written) and tracks each note's extraction until a
    memory arrives. Picking another customer or category forgets every conversation and bumps an epoch, so a late
    read for the previous customer resolves nothing. `shared/memoryTimeline.ts` lays the conversations out as
    Timeline columns. Pack reads and actions go in the Salesforce lane, a read with no pack and a saved note in the
    Agent Memory lane. Conversations stay in memory until a reload. The view, open side bar and customer are kept in
    `localStorage` (`afd360.memory.*`).
  - **Starting and restarting.** Opening the tab or picking a customer starts nothing; Start conversation does. New
    conversation ends the live session (Timeline keeps it, and its memory is still watched) and greets in a new one.
    Start over forgets every conversation, as a customer change does, then greets. A start holds the epoch it began
    in, so a second click waits and a start overtaken by a customer change ends the session it opened.
  - **Side bar.** All calls (six KPI tiles over the per-turn groups), Memory, Statements and Prompts share one slot
    (`SidePanel`), one at a time. In Live it's a third column beside Steps from 1400 px and a slide-over below; in
    Timeline only Statements and Prompts open, as a slide-over. Inserting a line leaves it open; Escape closes it
    unless a dialog is open.
  - **Finding what the agent wrote.** Before the first message the tab lists the customer's Beacon conversations; the
    new id after the turn is the agent's. Read and write steps are inferred from the agent's progress labels
    (`stepKind` in `shared/memoryDemo.ts`). After a write it re-reads the memory category every 10 s until a new memory
    appears (extraction takes about a minute and needs no close). The Wire's usage lookup retries every 10 s too, with
    no time limit and through failed lookups, until Data 360 has the turn's tokens; Chat keeps its 30 s / 10 min default.
  - **Suggested scenarios.** `/api/agent-memory/suggest` reads the customer's memories (one JWT login, then
    `GET /memory` page by page, up to 20 pages with 45 s each), then the 9 context packs, and builds a corpus
    (`buildCorpus` in `shared/suggestedScenarios.ts`: memories first, each pack capped at 12,000 characters, newest
    rows kept, `trimmed` set when cut). If the first memory page fails, memories count as not loaded; if a later
    page fails, the pages already read are kept and the corpus says "Some memories didn't load". It sends the
    corpus to the `AFD360_Suggest_Scenarios` prompt template (`POST /einstein/prompt-templates/.../generations`,
    Claude Sonnet 4.6, version 2 active) and takes the first balanced JSON object in the reply that holds
    `customerScenarios` or `bankerScenarios`, so braces in the prose around it don't break the parse. A template
    HTTP error keeps its status (the route answers 502); a timeout says "The template didn't reply in time."
    `checkEvidence` drops any scenario whose evidence doesn't match a memory or a single pack row (a value under 5
    characters must equal a whole cell), and customer scenarios may cite only memories and the 6 customer packs. A
    scenario built on a memory has no Earlier line, so Steps ticks "Already in memory". The set is saved to
    `data/suggestions/<orgId>/<customerId>.json` (`server/suggestionStore.ts`, which rejects a file whose scenarios
    or evidence are the wrong shape) and read back by `/suggestions` when the customer is picked. If the save fails,
    the set still comes back with a `saveError` notice. The reads are labelled `Suggest read: …` and show in All
    calls as "Read for Suggest scenarios", outside the Context reads KPI. On the web side `suggestFlow.ts` runs
    the picker: a "checking" placeholder until the saved set loads, the old set kept with a status line while a
    new one is written, one run per customer (a second click is ignored, and switching away and back resumes it),
    and a reply for a customer who is no longer selected is dropped with its wire (the server has saved it, so the
    next visit loads it). A failure or an empty set shows the reason and Try again.
  - **Reads.** A memory category reads back only if the agent is subscribed to it (otherwise 403 "Access forbidden").
    Customer search finds person accounts by name with one SOQL call (`/api/agent-memory/customers`). The three
    Morris rehearsal customers are pinned in `shared/memoryDemo.ts`, and Send works for any customer.
- **Admin → Orgs:** add, edit, delete, test and activate org profiles. Each org can also hold an optional Data Cloud
  app (key and secret, encrypted like the main secret) for the Notebook, and an optional Agent Memory app (key, user,
  agent API name and PEM private key, encrypted) for the Memory module.
- **Theme picker:** 17 runtime themes (`themes.ts`), at the foot of the rail. HXL cards follow the active theme.

## Server routes

| Route | Purpose |
|---|---|
| `/api/orgs*` | Org profiles, test, activate |
| `/api/orgs/:id/agents` | Agent list (BotDefinition and Agent API support) |
| `/api/conversations*` | Create (starts a session and warms HXL), list, get, delete; `messages` and `confirm` stream a turn over SSE; `usage/:traceId` returns a turn's Data 360 token usage (`server/usage.ts`) and logs the lookup to the conversation's wire |
| `/api/mcp/connect`, `/call`, `/app-call`, `/read` | Hosted MCP client and MCP Apps host proxy |
| `/api/connect/catalog`, `/api/connect/call` | Read the operation catalog or send one catalog-defined Connect REST request with masked Wire telemetry |
| `/api/query/data-spaces`, `/catalog`, `/run`, `/status`, `/rows`, `/cancel` | Data 360 Query API: data spaces, object catalog, SQL submit, polling, paging, cancel. Each response carries its `wire` entries |
| `/api/query/read` | REST reads: data graph, calculated insight, profile, Universal ID lookup |
| `/api/agent-memory/config`, `/packs`, `/context`, `/conversations`, `/conversation`, `/memories` | Agent Memory reads for one customer and the org's registered agent. Each response carries its `wire` entries |
| `/api/agent-memory/suggestions`, `/suggest` | The customer's saved suggested scenarios; generate a new set from memories and context packs with the `AFD360_Suggest_Scenarios` prompt template. Each response carries its `wire` entries |
| `/api/agent-memory/send`, `/close` | Agent Memory writes (start or extend a conversation, close it). Refused without `approved: true` |
| `/api/notebook/status`, `/run`, `/interrupt`, `/restart` | Notebook kernel for an org: status (starts it), run a cell (outputs plus masked `wire`), interrupt, restart |
| `/api/mcp/hxl`, `/hxl-runtime` | HXL cards for an agent action output, and the HXL runtime page |

## Known platform issues

- **Coworker create-record over the Agent API:** Case works; Lead and Task fail on create-layout required fields.
  See [bug-coworker-create-record-agent-api.md](bug-coworker-create-record-agent-api.md). Cumulus Assistant's
  `create_task` (`AFD360CreateTask`) works.
- **Masked URLs:** the Agent API masks URLs inside action data (`URL_Redacted`); record URLs are kept.
- **Data Cloud Python connector:** `salesforce-cdp-connector` warns that it's deprecated in favor of
  `salesforce-datacloud-connector`, but that package is only `2.0.0b1` on PyPI and has no client credentials flow
  (its README describes `2.0.0b2`, which adds `auth_type="client_credentials"`). The notebook stays on 1.0.20 until
  b2 ships.

## Out of scope

App login, Postgres, Data 360 writes (ingest, segments, mappings), and resuming a session after Salesforce expires it.
