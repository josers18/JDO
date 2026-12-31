# AGENTS.md — AFD360_Utilities

Local test bench for Agentforce and Data 360 APIs that SEs use to demo the raw API live to customers. Read
[README.md](README.md) for the feature list, [docs/architecture.md](docs/architecture.md) for how it works, and
[PRODUCT.md](PRODUCT.md) / [DESIGN.md](DESIGN.md) before UI work.

# Product context

- Shown live on screen-shares: what was sent, what came back and how long it took must stay visible (Wire panel).
- Nothing changes in the org without a visible approval.
- Default org: finsdc3 (alias `jdo-gj9q5q`). Orgs are configured in **Admin → Orgs**.

# Tech stack

- Server: Express 5 + TypeScript, run with `tsx` (Node ≥ 20).
- Web: Vite + React 19 + TypeScript + Tailwind v4, `lucide-react` icons.
- Shared pure logic in `shared/`, tested with vitest.
- Salesforce: one External Client App per org, OAuth client credentials (`api`, `chatbot_api`, `sfap_api`, `mcp_api`),
  plus an optional Data Cloud app per org for the Notebook (`api`, `cdp_api`, `cdp_query_api`, `cdp_profile_api`).
- Notebook: Python 3 in `.venv` (`salesforce-cdp-connector==1.0.20`, pandas, matplotlib), CodeMirror cells.

# Project structure

```
server/      Express API: Agent API sessions + stream normalizer, MCP client/host, Data 360 query + REST reads,
             notebook kernels, Agent Memory runtime (agentMemory.ts, agentMemoryRoutes.ts), orgs
shared/      Pure logic used by both sides (types, sqlAssist, gridView, turnStats, citations, notebookStats, agentMemory,
             memoryDemo, memoryStory, memoryTimeline)
web/src/     React app: chat, MCP, query/ (ObjectBrowser, SqlEditor, ApiForm, ResultsGrid in QueryModule, RecordPanel),
             notebook/ (NotebookModule, CellEditor, CellStatsPanel), agentMemory/ (AgentMemoryModule, CustomerWidget,
             BehindTheScenes, TimelineView, SidePanel, messenger.css)
python/      Notebook kernel (kernel.py, JSON-lines protocol) and requirements.txt
test/        vitest suites + recorded Agent API streams (fixtures/*.sse)
salesforce/  HXL demo metadata deployed to finsdc3 (Apex actions, widgets, Lightning types, AFD360Demo MCP server)
docs/        architecture, HXL, platform bug reports
data/        orgs, conversations, wire logs, caches (gitignored)
```

# Commands

```bash
npm install
npm run dev         # web :5173 (proxies /api), API :3001, widget sandbox :3002 — loopback only
npm test            # vitest run
npm run typecheck   # tsc --noEmit, includes test/
npm run notebook:setup       # .venv for the Notebook kernel (once, or after requirements.txt changes)
npm run build && npm start   # single Express process serving web/dist
```

# Architecture

- Every Salesforce call goes through the server (tokens never reach the browser) and is recorded as a `wire`
  entry, masked, so the UI can show it.
- Agent API streams are normalized in `server/normalize.ts` into app events relayed over SSE.
- Query module: catalog per data space (cached server-side; reload button refetches), SQL via `/ssot/query-sql`,
  REST reads via `/api/query/read`. Grid sort/filter is client-side over loaded rows (`shared/gridView.ts`).
- Notebook: one `python/kernel.py` process per org (`server/notebook.ts`). The kernel patches
  `requests.Session.send` and reports each HTTP call; the server masks it (`server/wire.ts`) and tags it with the
  cell's execution count. Credentials reach the kernel only as env vars; the cell-facing `org` hides the secret.
  Cell stats (`shared/notebookStats.ts`) are derived from those wire entries only; `Query next batch` pages fold
  into the query before them, so keep that label if the kernel's labels change.

- Agent Memory: `server/agentMemory.ts` signs a JWT-bearer login (RS256, Node `crypto`), exchanges it at
  `/services/a360/token` for one customer (`xid`) and agent (`aid`, the API name), and calls the Beacon host that
  exchange returns under `/api/v1/agentic`. Tokens are cached per org, agent and customer; a 401 logs in once more.
  Beacon wants different data space and agent headers per endpoint family (`Plane` in `agentMemory.ts`). The
  routes under `/api/agent-memory` return the wire like the Query routes, and the two writes (`/send`, `/close`)
  refuse without `approved: true`. Body builders and readers are pure functions in `shared/agentMemory.ts`.
  The Memory tab doesn't call those writes: it talks to the agent through the Chat routes and only reads Beacon;
  its demo logic (topics, pinned customers, pack and step names) is in `shared/memoryDemo.ts`. The tab
  has Live (customer widget + Steps) and Timeline (swimlanes across conversations) views. All calls, Memory,
  Statements and Prompts open one at a time in a side bar (`SidePanel`): a third column from 1400 px, a slide-over
  below. Nothing starts on its own: Start conversation opens a session with `individual_id` and
  `customer_first_name` variables and sends the hidden `[conversation started]` (`GREETING`), so the agent's welcome
  is the first bubble; that greeting turn shows as "Conversation started" and isn't counted as a turn. Per-turn stories and extractions come from
  `shared/memoryStory.ts`, Timeline columns from `shared/memoryTimeline.ts`. Its Messenger look is scoped to
  `.memory-look` (`messenger.css`) and stays light under dark themes.

# Conventions

- Put parsing and SQL-building logic in `shared/` as pure functions and test it there; components stay thin.
- Match the existing terse comment style: one line on *why*, no restating the code.
- Theme colors come from CSS variables (17 themes, some with light sidebars) — mix with `var(--side-ink)` /
  theme tokens rather than hardcoding colors.
- Responsive range 900–2560 px with no horizontal scroll.

# Testing

- Run `npm run typecheck` and `npm test` before committing.
- UI is verified live in the browser against finsdc3; open a new page (`context().newPage()`) rather than resizing
  the user's tab.

# Common mistakes

- `:source` is a reserved word in Data 360 SQL named parameters — use `:src` / `:obj`.
- Unified link DMOs join `Unified<X>__dlm` on `ssot__Id__c = UnifiedRecordId__c`; Universal ID lookup needs
  `ssot__DataSourceId__c` and `ssot__DataSourceObjectId__c` from the link DMO.
- Search-index chunk DMOs join on `RecordId__c`; vector scores are `score__c`, hybrid `hybrid_score__c`. An empty
  chunk DMO returns 0 rows, not an error.
- The Agent API `metrics` field is always empty; token usage comes from Data 360 telemetry minutes later.
- After a Salesforce session timeout a fresh token can still fail with `INVALID_JWT_FORMAT`; the client retries.
- The Data Cloud connector's `/services/a360/token` exchange rejects JWT-format tokens ("invalid subject token"),
  and the Agent API app must issue JWTs. That's why the Notebook has its own Data Cloud app (JWT tokens off).
- Don't add scopes to the Agent API app: adding `cdp_profile_api` made every token request fail with "too many
  scopes requested".
- Keep `salesforce-cdp-connector` pinned at 1.0.20 — its successor `salesforce-datacloud-connector` is `2.0.0b1` on
  PyPI, without client credentials. Revisit at `2.0.0b2` (scope name `cdpquery`).
- New secret-bearing fields on the wire need adding to `SECRET_KEYS` / `SECRET_PARAMS` in `server/wire.ts`
  (`subject_token` leaked until the masking test caught it).
- Prompt Builder (DC_Tearsheet): "Save as a New Version" gives no feedback and the new versions land minutes later, so
  after one click wait and read the version list before clicking again. Backspace over a merge-field chip corrupts the
  editor (reload to discard); add text by clicking right of a line, End, Enter. See
  [docs/dc-tearsheet-memory.md](docs/dc-tearsheet-memory.md).

# Related docs

- [docs/architecture.md](docs/architecture.md), [docs/hxl.md](docs/hxl.md),
  [docs/dc-tearsheet-memory.md](docs/dc-tearsheet-memory.md)
- [DESIGN.md](DESIGN.md), [PRODUCT.md](PRODUCT.md)
- `../Agentforce_Agent_API` — the External Client App setup
- Root [CHANGELOG.md](../CHANGELOG.md)
