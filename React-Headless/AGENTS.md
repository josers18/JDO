# AGENTS.md — React-Headless

This file orients AI coding agents working in `React-Headless`. It is the tracked project-context primer; the local-only `CLAUDE.md` mirrors it with tool-specific notes. Read this first.

# Product context

`React-Headless` builds **React-on-Salesforce** apps with the Salesforce Multi-Framework **UI Bundle** feature. It ships a three-persona banking cockpit suite for Cumulus Financial Services:

- **ReactRetail** — retail banker morning home + customer 360 (runs on live data).
- **ReactWealth** — wealth-management advisory desk.
- **ReactCommercial** — commercial-banking relationship command center; customer 360 includes a **Company Intel** tab (ZoomInfo firmographics, BoardEx governance, MSCI ESG, SEC filings) and the home dashboard carries a book-level **Delinquency Watch** panel.

Plus a `_shared` source library. Each cockpit is a full-page app: navigation, KPI strips, tables, charts, AI/ML tiles, and a customer-360 drill-in, styled with the **Aurora Glass** design system (light mode, frosted glass, one blue→violet accent, per-persona accent colors).

# Tech stack

- React 19 + Vite 7 + TypeScript, Tailwind v4 (`@tailwindcss/vite`), shadcn/ui ("new-york", lucide icons).
- `@salesforce/platform-sdk` ^10.6 + `@salesforce/ui-bundle` ^10.6 — `createDataSDK()` gives `sdk.graphql` for record data and `sdk.fetch` for Apex REST.
- `@salesforce/agentforce-conversation-client` — real Agentforce chat embedded via Lightning Out 2.0 (`embedAgentforceClient`); reuses the app's authenticated session.
- React Router (`createBrowserRouter`).
- Vitest for unit tests; Playwright for e2e.
- Apex REST bridges React → the platform (all `@RestResource`): `DcBridgeRest` (`/dc/query`, Data Cloud SQL), `DcPromptRest` (`/dc/prompt`, prompt flows), `AiGenerateRest` (`/ai/generate`, Einstein text generation), `CrmWriteRest` (`/crm/*`, record writes, including `opportunity` for the cross-sell grid), `CommandCenterConfigRest` (`/config/*`, per-center AI config + model catalog). Plus `ModelCatalogProbe` — a `Queueable` that discovers live foundation models by probing them (no listing API exists) and caches survivors.
- SFDX project, `sourceApiVersion` 67.0. Target org `jdo-oe0sdd` (org id `00Dam00000Uo32qEAB`, == `storm-16a17dc388fbe6` — the older `jdo-1lrnov` / `jdo-0pz8au` aliases still resolve to this same org (verified 2026-11-11); use `jdo-oe0sdd`).

# Project structure

```
force-app/main/default/
├── uiBundles/
│   ├── _shared/          # NON-DEPLOYED source library, imported via the @shared alias.
│   │   └── src/{theme,data,hooks,components,charts}/   # tokens+ThemeProvider, graphqlClient,
│   │                                                   #   dataCloudClient, useAsyncData, primitives,
│   │                                                   #   components/config/ + data/{configClient,configCache},
│   │                                                   #   components/home/{WorkspacePanel,DataExplorerModal,…}
│   │                                                   #   + data/priorityQueue (queue blender)
│   ├── ReactRetail/      # src/{home,client,data}/ — live-data cockpit
│   ├── ReactWealth/      # live-data cockpit (real default, mock fallback)
│   └── ReactCommercial/  # live-data cockpit + Company Intel tab + Delinquency Watch
├── lwc/accountRelationshipNetwork/  # Native Lightning Account page graph
├── applications/         # <App>.app-meta.xml — CustomApplication, binds <uiBundle>c__<Name>
├── objects/              # CommandCenterConfig__c — the config singleton (per-center JSON + model cache + per-user brand-theme / display-size maps)
├── pages/                # <App>Launcher.page — VF "launch card", App Launcher bridge to the App Domain
├── tabs/                 # <App>App.tab — CustomTab (waffle-menu tile) targeting the launcher page
├── permissionsets/       # <App>_Access + CommandCenterConfigAdmin (config-field FLS)
└── classes/              # DcBridgeRest, DcPromptRest, AiGenerateRest, CrmWriteRest, CommandCenterConfigRest,
                          #   ModelCatalogProbe, AccountNetworkController and tests
docs/                     # DEPLOYMENT_GUIDE.md, DEPENDENCY_MANAGEMENT.md, customer-360-inventory-and-gaps.md, plans/, specs/
```

`_shared` is not a deployable UIBundle — it has a `.uibundle-meta.xml` but no `dist/`, so any source-scanning `sf` command (`delete source`, `retrieve start`) errors on it. Work around with manifest-based deploys.

# Commands

All React-app commands run **from the bundle directory** (substitute the app name):

```bash
cd force-app/main/default/uiBundles/ReactRetail
npm install
npm run dev            # Vite dev server (~:5173); dev:design for design mode
npm run build          # tsc -b && vite build -> dist/
npm run test -- run    # single Vitest pass (CI mode)
npm run lint
```

Deploy the bundle + app + permset together, from the **project root**:

```bash
sf project deploy start \
  --source-dir force-app/main/default/uiBundles/ReactRetail \
  --source-dir force-app/main/default/applications/ReactRetail.app-meta.xml \
  --source-dir force-app/main/default/permissionsets/ReactRetail_Access.permissionset-meta.xml \
  -o jdo-oe0sdd --json
```

Always capture `--json` and read `status` / `numberComponentErrors`. See `docs/DEPLOYMENT_GUIDE.md` for the full runbook and the beta-migration procedure.

# Architecture

- **Entry & routing** — `src/app.tsx` mounts `createBrowserRouter`; the basename comes from `globalThis.SFDC_ENV.basePath` (platform-injected), trailing slash stripped. Do not hardcode it. Routes live in `src/routes.tsx` as a `RouteObject[]` under `AppLayout`; nav auto-builds from routes carrying `handle: { showInNavigation, label }`.
- **Data-access rule** — origin decides the client: **SalesforceDotCom → GraphQL** (`executeGraphQL`), **Snowflake/Databricks → Apex bridge** (`queryDataCloud` → `DcBridgeRest` → `ConnectApi.CdpQuery.queryAnsiSqlV2`). Both are exposed from `@shared`.
- **Mock/real toggle** — `src/data/dataSource.ts` per app: `resolve(domain, mockFn, realFn)` with `modeFor` / `setDomainMode`. All three apps default to real for `core` / `dataCloud` / `agentforce`, with per-domain mock fallback. This keeps mock↔real a body-only swap behind identical fetcher signatures.
- **In-org surface** — a UIBundle becomes a Lightning app via a `CustomApplication` (`<uiType>Lightning</uiType>`, `<uiBundle>c__<Name></uiBundle>`) with `<target>CustomApplication</target>` on the bundle meta. It serves at the **Salesforce App Domain** (`…--c.<host>.my.salesforce.app/app/c__<Name>`), NOT `/lightning/app/<name>`.
- **In-app chrome & AI** — each cockpit renders native-style Salesforce chrome inside the React shell (`_shared` `AppLauncher` 33-icon waffle, `GlobalSearch` multi-object, `UserMenu`, `NotificationBell`), plus real Agentforce chat via the Conversation Client (`AgentforceChat`, floating pink FAB). `AgentforceChat` also carries a 4-agent switcher — see Common mistakes for the re-embed rule.
- **Cross-sell white-space grid** — `CrossSellWhitespaceLive` (`_shared/src/components/home/`) over `fetchWhitespace(persona, ownerId)` (`_shared/src/data/whitespace.ts`), in all three cockpits (Retail's `/growth`, Wealth/Commercial home). Rows: the 12 clients in the (view-as) book with the most eligible white-space value. Cells: **owned** = an open `FinServ__FinancialAccount__c` whose name matches the column (GraphQL); **score** = `BT_Offer_Eligibility__dlm` conversion probability (Snowflake `OFFER_ELIGIBILITY`, holdings-aware, so owned products get no row); **reason** = the same product held away (`BT_Plaid_Held_Away__dlm`) or the model rank. Clicking a cell filters the detail table; its next-step button creates a real Opportunity through `CrmWriteRest` `opportunity` (`LeadSource = 'Cross-sell grid'`, name `<product> — <client>`, Prospecting, close +60d, banker-owned). The header counts open grid opportunities and Closed Won in 30 days. Value ranking favors the least-owned clients (an owned product has no model row), so every persona reserves the last `HOLDER_ROWS` (3) rows for the book's top holders of its anchor product — Retail: Credit Card, Commercial: Corporate Card, Wealth: Managed Account and Roth IRA, alternated round-robin so the rarer Managed holders still get a row (CRM FA query on the primary owner's `OwnerId`, since the FA's own owner is the integration user). The data behind it (cards, plastics, corporate cards, outcome opportunities, transaction backfill) is generated by `scripts/crosssell/` (README runbook). **Score history & movers (2026-11-06):** each shown cell's 6-month series comes from `BT_Offer_Eligibility_History__dlm` (Snowflake `OFFER_ELIGIBILITY_HISTORY`, zero-copy); Data 360 computes the change (`FIRST_VALUE` window) and the 6-mo EV change. A cell is a mover when |score move| ≥ `SCORE_MOVE_MIN` (2 pts) **or** |EV move| ≥ `VALUE_MOVE_MIN` ($250), so large-basis offers (Investing, Managed Account, 401(k) Rollover) whose value swings with held-away balances still count. ▲/▼ follow the value move when it qualifies, else the score move. The detail table's **Rising / Falling** chips run `moversSql` across the whole book (not only the 12 shown rows), sorted by EV gained/lost. The falls come from Plaid v3 (market drift + ~4% of brokerage/IRA moved to another firm); after regenerating Plaid months, re-score the same months with `SP_GENERATE_OFFER_ELIGIBILITY` (see `../Snowflake_Offer_Eligibility/README.md`).
- **KPI history (real sparklines, 2026-11-05)** — `_shared/src/data/kpiTrend.ts`. Data Cloud tiles get their own period series: `perPeriodSql` lifts the summary query's `profile_x__c = (SELECT MAX(...))` pin into `GROUP BY` period with `ORDER BY … DESC LIMIT 8`, so the last point equals the tile value. `summaryTrend` never throws, so a failed query just drops the sparkline. Delta = last vs prior. Each shared fetcher returns `history: KpiTrend`. **Net Flow** (`fetchNetFlow(ownerId, 'Personal'|'Business'|undefined)`) shows weekly credits − debits over the last 8 completed weeks from `Financial_Transactions_BT_Snow__dll`. It has no delta because the sign flips. Snowflake `ACCOUNT_DAILY_BALANCE` is a running sum from $0 on 2026-07-24, so it is net flow, not a balance. CRM tiles and Pipeline Movement get theirs from Data 360 (see next bullet). `seedTrend` and the typed-in deltas are deleted, and `KpiCard` takes an optional `trend`.
- **Banker AI actions & CRM writes** — the home surface turns AI briefs into one-click actions through `_shared/src/components/home/` modals (Task, Schedule, Email, Case, Prep, Why, QuickView, DraftFollowups, AiResult). Two client/bridge pairs back them: `aiGenerateClient` → `AiGenerateRest` (`/ai/generate`, Einstein text — composed-first with a graceful fallback so a model miss never blanks the UI) and `crmWriteClient` → `CrmWriteRest` (`/crm/*`, record inserts). Write modals take an `onSaved` hook (fires only after a successful `crmWrite`, before close) wired to `useAsyncData`'s `refetch()`, which bumps the fetch generation WITHOUT flipping `loading` so a newly-created task/meeting appears in place without a spinner. `accountLookup` auto-fills the email recipient straight from the client's Account record (`PersonEmail`, falling back to the primary Contact).
- **Command-center cockpit view** — the banker home has two layouts behind a top-bar `HomeViewToggle` (`HomeViewProvider`, persisted per persona): the original stacked **Current list** and a **Cockpit** command center. The cockpit brief opens with a personalized time-of-day greeting + AI headline, an embedded **Right Now** card (the top next action, side by side at `lg:grid-cols-[1fr_340px]`), and a slim **Portfolio Pulse** strip; below it, a four-KPI **vitals** row (Retail/Commercial: Pipeline — consolidated with open-opps — Leads & Referrals, At-Risk, Net Flow; Wealth: Held-Away, Pipeline, Net Flow, At-Risk) → **Priority Queue + Recommended Actions** side by side → tabbed customer-360 **`WorkspacePanel`** → full-width **supporting band**. Selection is master-detail: clicking a client/task/opp/meeting anywhere drives the sticky `WorkspacePanel` (`WorkspaceSelection` context; a localStorage `WorkspaceSelectionProvider` holds pinned accounts). The cockpit is **de-duplicated, sidebar-first**: the bottom detail boxes were removed, so the KPI vitals, the Portfolio-Pulse header, and the left `CommandRail`'s section links all open a `DataExplorerModal` (search/filter/table) — explorers cover activity / pipeline-movement / at-risk / agenda / opportunities / **leads** / **goals** / **lifeEvents**; a row there opens a stacked read-only `DetailModal`. Because the cockpit drops the on-page anchors those rail links used to scroll to, `WorkspaceSelection` carries a `SectionNavRequest` bridge: the rail scrolls when an anchor exists (classic view) and otherwise raises a nav intent the page maps via `NAV_TO_EXPLORER` to the matching modal — which keeps `HomePage.tsx` byte-identical across the three persona bundles. The Priority Queue renders through `PriorityQueueCard`, fed by the shared **`buildPriorityQueue`** blender (`_shared/src/data/priorityQueue.ts`) — it merges the persona's signature risk feed with opportunity- and overdue-task-derived items, each carrying a signal-native `dueDate` so severities interleave when sorted by due date rather than clustering by severity. **Reserved slot (2026-11-04, PR [#156](https://github.com/josers18/JDO/pull/156)):** the Plans 14–16 feeds (Demandbase intent / competitor research, Harmonic funding, UserGems champion departures in Commercial; UserGems liquidity events in Wealth and Retail) sit beside Who-to-Call as their own queue items. Their items carry `reserveSlot`, and when none of them ranks into the top 8 on score, `buildPriorityQueue` swaps the strongest one into the last row, so one new signal always shows. Retail uses it only through liquidity events (2026-11-04). On the alerts rail each account gets at most one of these alerts: competitor, then champion, then funding, then intent surge.
- **CRM KPI history (2026-11-06, plan step 4): computed in Data 360, no custom object.** Rule: whenever possible, calculations run in Data 360 (Query API, Calculated Insights, Data Transforms, Semantic Models, Data Graphs), not in Apex and not in custom snapshot objects. `_shared/src/data/crmKpis.ts` `fetchCrmKpis(effectiveUserId)`:
  - **Live tile values** come from uiapi **aggregate** SUM/COUNT. This fixed two truncation bugs: the Pipeline tile summed only the top 200 list rows (Sarah's tile showed $20M; her real pipeline is $259M), and Leads/Goals had capped at the first 6.
  - **The 8-point weekly series** (today included) comes from one ANSI SQL query (`historySql`, sent through `DcBridgeRest`) over the CRM-ingested DMOs. It reconstructs "open as of" the end of each of today − 7k (k = 7…0):
    - `ssot__Opportunity__dlm` by `ssot__OwnerUserId__c`. The close moment is `LEAST(CloseDate, LastModifiedDate)`, because the org has no stage-change date or OpportunityHistory DMO and many closed opps carry future CloseDates.
    - `ssot__Case__dlm` joined to `ssot__Account__dlm.ssot__OwnerId__c`.
    - `ssot__Lead__dlm` by `ssot__OwnerId__c`, using `ConvertedDate`.
  - **Series vs. tile:** the delta compares Data 360 with Data 360; it never compares the live CRM value against Data 360 history. Ingestion lag would otherwise show up as a fake jump (Sarah's 2026-07-31 lead isn't in `ssot__Lead__dlm`).
  - **Stages:** the per-stage history covers currently open opps only, since a closed opp's earlier stage isn't in Data 360.
  - **Goals:** live value only, with no history, because `ssot__FinancialGoal__dlm` has no owner field.
  - **Scope:** the banker's book when viewing as a banker or when the user owns opps or leads; otherwise the visible totals with no history.
  - **Open Cases:** the trend is CRM only (the note says "(trend)").
  - **Backdated activity generator + runbook:** `scripts/kpi_history/`. Its records flow into the DMOs through the CRM connector.
  - An earlier `Cockpit_KPI_Snapshot__c` + Apex job version was deleted from the org on 2026-11-06.
- **In-app Configuration & self-updating model catalog** — each cockpit carries a `/config` route (`ConfigPage`, `handle.label` "Configuration") where an admin picks, per generative AI action, which Agentforce Models API model runs it, plus generation params (temperature/max-tokens; *stored & clamped but not yet applied* — the Apex Models API binding exposes only a per-request model name). Settings are **org-level and shared**: one `CommandCenterConfig__c` singleton (DeveloperName `GLOBAL`), one JSON blob per center, read/written through `CommandCenterConfigRest` (`/config/*`) by `configClient`, and primed into `configCache` so the home page's next action uses them without a reload. The **model catalog is genuinely self-updating**: the org exposes no API that *lists* foundation models, so `ModelCatalogProbe` (Queueable) discovers live ones by *calling* a forward-looking candidate superset (a live model returns `Code200`, a retired one throws) and caches survivors onto `Model_Catalog_Cache__c`. `GET /config/models` serves that cache instantly and enqueues a background refresh when stale (24h TTL) or force-requested (`?refresh=1`, the "Refresh models" button), debounced 10 min so concurrent loads don't stack billable probe jobs — falling back to a curated list until the first probe lands.
- **Per-user brand theming & display size** — a theming UI builds, names, edits, and activates holistic **brand themes** (multi-color logo palette via `paletteExtract` + complementary suggestion, per-element/role color mapping with hex/RGB `ColorInput`, an optional dedicated **AI accent** as a third brand color, agent-bubble + aurora-wash colors, plus fixed always-available **Light/Dark** baselines) and picks an app-wide **display size** (font/UI scale). The token machinery lives in `_shared/src/theme/` (`brandThemes`, `activeBrand`, `applyActiveTheme`, `defaultThemes`, `displaySize`, `paletteExtract`); `applyActiveThemeOnLoad()` runs once in each `app.tsx` (fire-and-forget — renders the persona default first, swaps to the brand on resolve, never blocks paint). Storage split: theme **definitions** are org-shared (`Theme_Library__c`), while the **active theme** and **display size** are per user — UserId-keyed maps in `Active_Themes__c` / `Display_Sizes__c` on the same `CommandCenterConfig__c` singleton. Same apexrest-bridge constraint as the rest of the app: `brandThemeClient` reads/writes through `CommandCenterConfigRest` routes `/config/themes`, `/config/active-theme`, `/config/display-size`, and `/config/brand-logo?url=` (server-side logo fetch → base64, since gstatic faviconV2 replaced the now-301'ing google s2 favicon endpoint). FLS for the three new fields is granted by the `CommandCenterConfigAdmin` permission set.

# Conventions

## React / TypeScript

- Path aliases: `@`, `@api`, `@components`, `@utils`, `@styles`, `@assets` (in `vite.config.ts` + tsconfig), plus `@shared` → the `_shared` library.
- Keep persona content bespoke; share only plumbing and primitives via `@shared`.

## GraphQL (via `sdk.graphql`)

- HTTP 200 ≠ success — always parse the `errors` array (`executeGraphQL` does this and throws).
- `@optional` on every read field (FLS); `first:` mandatory on every query.
- **`Id` returns as a plain string on nodes; every other scalar is wrapped in `{ value }`.** Read `node.Id` directly; read others via `node.Field.value`.
- `accountNamesQuery` (home cards) has `first: 50`, so look account IDs up in chunks of 50 (`homeDataReal.ts` does). One call with more IDs silently drops the rest, and those rows render as raw IDs.
- Scope a client's goals through the plan: `FinancialGoal(where: { FinancialPlan: { AccountId: { eq: "<accountId>" } } })`. `FinancialGoal` has no account field of its own; an unfiltered query shows every client the same goals.

## CSS

- Aurora Glass tokens live in `_shared/src/theme/tokens.css`; light mode IS Aurora. `ThemeProvider` only injects persona-accent overrides. Typography is the **Apple SF Pro system stack** for both body and headings (`-apple-system, BlinkMacSystemFont, 'SF Pro Text'/'SF Pro Display', 'Helvetica Neue', Arial, sans-serif`), set once via the `--font-sans` / `--font-display` tokens in each bundle's `src/styles/global.css` `@theme` block — Tailwind regenerates the `font-sans`/`font-display` utilities from the tokens, so consumers flip without touching call sites. It's OS-native (no webfont download, CSP-safe); no sans/serif webfont is imported, only `@fontsource/ibm-plex-mono` for `--font-mono`. One ambient `--wp-aurora` gradient — don't add competing gradients.

## Tests

- Run `npm run test -- run` from each persona source bundle. Run `npm run test:unit -- -- --runInBand` from the project root for Lightning. The [December 15 verification table](artifacts.md#release-verification) lists suite counts and separate Salesforce controller results. Use [the network deployment guide](docs/DEPLOYMENT_GUIDE.md#updating-the-relationship-network) for the scoped `AccountNetworkControllerTest` run. Other Apex tests include `DcBridgeRestTest`, `DcPromptRestTest`, `AiGenerateRestTest`, `CrmWriteRestTest` and `CommandCenterConfigRestTest`.

# Common mistakes

- **Deploying to `/lightning/app/<name>` and concluding it's broken.** That path always redirects to the org default; the real URL is the App Domain (`…my.salesforce.app/app/c__<Name>`).
- **Expecting the App Launcher (waffle) tile to open the app.** The raw `CustomApplication` tile lands on `one:noNavItems` — the App Domain can't be iframed (`frame-ancestors 'self'`) and scripted top-nav out of the LEX tab is blocked. Bridge via a VF launch-card `CustomTab` with a `target="_top"` button (see `pages/<App>Launcher.page`). A `.page` source must not contain `<!DOCTYPE html>`.
- **Dependabot alerts are transitive** — they won't clear from a direct bump or range-widen. Fix via `overrides` in the bundle `package.json` + regen lockfile; use a *scoped* override when only a nested copy is vulnerable (see `docs/DEPENDENCY_MANAGEMENT.md`).
- **Plain-redeploying a beta bundle** and expecting the binding to take — the stale AppMenuItem survives. Delete + redeploy.
- **Reading `CustomApplication.Metadata` to check the `uiBundle` binding** — Tooling doesn't surface that field; it looks dropped even when correct. Verify in the browser.
- **`sf project delete source` on this repo** — errors on the non-deployable `_shared` bundle. Use a destructiveChanges manifest from a throwaway DX project.
- **Treating `Id` as `{ value }`-wrapped** — it isn't; you'll get empty strings.
- **Formatting date-only values in local time.** `new Date('2026-10-24')` is UTC midnight, so `toLocaleDateString` shows the day before in US time zones. Pass `timeZone: 'UTC'` (see `shortDate` in `full360DataReal.ts`).
- **Showing CoreLogic value/equity/HELOC for renters.** Renters have null property values on the latest quarter; gate the Full 360 property card on `is_owner__c` and show "—".
- **Assuming `PERSONAL_PRODUCT_RECOMMENDATION__dlm` exists** — only the `_INPU` feature-input DMO does; next-best-product must be derived. `Bank_Churner__dlm` keys on email/Id, not Account — use `CSAT_Snowflake__dlm` (account-joinable) for per-client signals.
- **Switching Agentforce agents by mutating the mounted frame's `configuration`** — it only relabels the chrome. ACC's inner LWC reads `configuration` once at mount, so the running conversation stays on the original agent. Switch by **re-embedding** (`embedAgentforceClient` teardown + re-mount keyed on the agent id) with one `requestAnimationFrame` between teardown and re-embed so Lightning Out's global registry settles. The "already registered to another App" console error during re-embed is **non-fatal** — the fresh session loads regardless; don't "fix" it by abandoning re-embed.

## Maintaining V2 networks

- Work in the three original persona source folders and `_shared`. Refresh the three V2 outputs using the [network runbook](docs/DEPLOYMENT_GUIDE.md#updating-the-relationship-network). Keep original app outputs unchanged for a V2 release.
- Regenerate `networkEngine.js` with `node scripts/wealth_graph/sync-network.mjs` and verify with `--check`. Edit the shared modules directly. The same visible graph drives customer counts, household rollups and influence in React and the Account LWC.
- Compare CRM changes with [Business Profile Structure](../DC_BusinessProfileWidget/docs/HOW_TO.md#compare-structure-with-network). It uses a separate Apex reader. Keep simulated paths out of that view.
- [Release artifacts](artifacts.md) and [network diagrams](docs/NETWORK_DIAGRAMS.md) map the source, generated files, tests and calculation.

# Related docs

- `docs/ACCOUNT_RELATIONSHIP_NETWORK.md` — V2 graph and Lightning record component, source rules and generated engine.
- `docs/WEALTH_V2_ADVISOR_DESK.md` — advisor workflows and WealthGraph selection.
- `scripts/wealth_graph/README.md` — Snowflake demo cohorts and verification.

- `README.md` — quick start, deployed-app URLs, layout.
- `docs/DEPLOYMENT_GUIDE.md` — full deploy runbook + beta migration + App Launcher tile bridge.
- `docs/DEPENDENCY_MANAGEMENT.md` — npm advisory handling via `overrides` (transitive-dep fix pattern + scoped-override rule).
- `docs/customer-360-inventory-and-gaps.md` — the live-page parity floor + Data Cloud gap analysis + settled content contract.
- `docs/superpowers/plans/` — the foundation + persona implementation plans.
- `docs/superpowers/specs/` — design specs (Aurora redesign, Company Intel, home AI actions, schedule modal, command-center configuration).
- Sibling JDO projects (`DC_*_LWC`, `Cumulus_Assistant`, etc.) are reference context only.
