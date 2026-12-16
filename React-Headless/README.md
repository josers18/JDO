# React-Headless

A JDO subproject for building **React-on-Salesforce** apps using the Salesforce Multi-Framework UI Bundle feature.

Scaffolded from the `reactbasic` UI bundle template (React 19 + Vite 7 + TypeScript + Tailwind v4/shadcn). Unlike the `Multiframework_Recipes` port (a verbatim reference copy), this is a clean greenfield workspace to build JDO-native headless React experiences on the Agentforce 360 Platform.

It now hosts a three-persona banking cockpit suite — **React Retail**, **React Wealth**, and **React Commercial** — all sharing a single `_shared` source library (Aurora Glass design system, data clients, component primitives).

## Status

- **Created:** 2026-06-25
- **Target org:** `jdo-oe0sdd` (Cumulus Financial Services, Enterprise Edition — org id `00Dam00000Uo32qEAB` / `storm-16a17dc388fbe6`; the older `jdo-0pz8au` and `jdo-1lrnov` aliases point at this same org and still resolve, verified 2026-11-11; use `jdo-oe0sdd`)
- **API version:** 67.0 (see "Critical: API version" below)
- **Bundles:**
  - `uiBundles/ReactRetail/` — Retail banker home + customer 360 (live GraphQL + Data Cloud data)
  - `uiBundles/ReactWealth/` — Wealth advisory desk
  - `uiBundles/ReactCommercial/` — Commercial relationship command (Company Intel 360 tab + book-level Delinquency Watch)
  - `uiBundles/_shared/` — non-deployed source library, inlined into each bundle via the `@shared` alias
- **In-org:** all three persona apps are deployed as `CustomApplication`s and render at the Salesforce App Domain (see [Deployed apps](#deployed-apps)).

## Atlas V2 relationship networks

| App | Open your book | Open an individual network |
| --- | --- | --- |
| Wealth | [Advisor desk → WealthGraph](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactWealthV2/practice?desk=WealthGraph) | Relationships → select a household or client → Network |
| Commercial | [Network](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactCommercialV2/network) | Companies → select an account → Network |
| Retail | [Network](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactRetailV2/network) | Relationships → select a customer → Network |

Select an account to see direct connections. Filter by [company structure or CRM contacts](docs/ACCOUNT_RELATIONSHIP_NETWORK.md#compare-network-with-the-profile-widget), or open a branch to trace a path and inspect its source. The same graph is available for standard Salesforce Account pages as **Account Relationship Network** in Lightning App Builder.

See the [network guide](docs/ACCOUNT_RELATIONSHIP_NETWORK.md) for controls, household and customer colors, connection counts, relationship influence, combined balance ranges, individual node labels, permissions and page placement. The [deployment guide](docs/DEPLOYMENT_GUIDE.md#updating-the-relationship-network) covers builds and verification. The [Snowflake runbook](scripts/wealth_graph/README.md) records the synthetic cohorts.

[Network diagrams](docs/NETWORK_DIAGRAMS.md) · [Release artifacts and test results](artifacts.md) · [Business Profile Structure](../DC_BusinessProfileWidget/docs/HOW_TO.md#compare-structure-with-network)

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | v22+ | |
| npm | latest | |
| Salesforce CLI | v2.130.7+ | includes the `ui-bundle-dev` plugin (`sf template generate ui-bundle`) |

## Verified facts (the hard-won ones)

Confirmed against `jdo-0pz8au` on 2026-06-25 — these override stale public docs:

1. **UIBundle deploys to Enterprise Edition PRODUCTION**, not just scratch/sandbox. The April 2026 beta docs ("scratch/sandbox only") are stale for Summer '26 orgs.
2. **Critical: the real gate is API version, NOT org edition.** The `UIBundle` metadata type is not exposed below a recent API version. At `sourceApiVersion 64.0` every component fails with *"Not available for deploy for this API version."* At **67.0** (the org's version) it deploys clean. Keep `sourceApiVersion` aligned to the org.
3. **There is no Setup toggle to enable.** The `AgentforceVibesInReact` Setup page (Setup → "React Development with Agentforce Vibes and Salesforce Multi-Framework") is informational only. Its absence of an "Enable Domain" button means the Salesforce App Domain is already enabled.
4. **`graphql:schema` introspection is NOT required to build/deploy.** Generated GraphQL types live in the source tree once committed. Only re-run introspection after adding new GraphQL operations — and note it can hang for minutes against a full production-org schema.
5. **A UIBundle DOES become a Lightning app** — pair it with a `CustomApplication` that has `<uiType>Lightning</uiType>` and `<uiBundle>c__<Name></uiBundle>`, and add `<target>CustomApplication</target>` to the `.uibundle-meta.xml`. Two gotchas: (a) the app renders at the **Salesforce App Domain** (`https://<myDomain>--c.<...>.my.salesforce.app/app/c__<Name>`), **not** at `/lightning/app/<name>` (that path shows "invalid or inaccessible" and redirects to the org default). (b) A bundle deployed during the beta carries a stale AppMenuItem — a plain redeploy won't fix it; you must **delete + redeploy** (see [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)).
6. **Never deploy with `--ignore-conflicts` blindly** — it masked a hard failure as exit code 0. Always capture `--json` and read `status` / `numberComponentErrors`.
7. **The App Launcher (waffle) tile can't open a UIBundle app directly.** Clicking the raw `CustomApplication` tile lands on `one:noNavItems`. The app renders only at the App Domain, which sends `frame-ancestors 'self'` (can't be iframed) and blocks scripted top-nav out of the LEX tab (no user gesture). The working bridge is a per-app **Visualforce "launch card"** (`<App>Launcher.page`) exposed as a **CustomTab** (`<App>App`), whose `target="_top"` button navigates to the App Domain URL — a user click is the one browser-sanctioned path. VF gotcha: a `.page` source may **not** contain `<!DOCTYPE html>` ("A DOCTYPE is not allowed in content").

## Build

Each bundle builds independently (substitute `ReactRetail` / `ReactWealth` / `ReactCommercial`):

```bash
cd force-app/main/default/uiBundles/ReactRetail
npm install
npm run build      # tsc -b && vite build -> dist/
```

## Deploy

The `.uibundle-meta.xml`, `CustomApplication`, and access permission set must deploy **together** (deploying the app before the bundle exists fails):

```bash
# from project root, with target-org = jdo-oe0sdd
sf project deploy start \
  --source-dir force-app/main/default/uiBundles/ReactRetail \
  --source-dir force-app/main/default/applications/ReactRetail.app-meta.xml \
  --source-dir force-app/main/default/permissionsets/ReactRetail_Access.permissionset-meta.xml \
  -o jdo-oe0sdd --json
```

For a bundle first deployed during the beta, a plain redeploy leaves a stale AppMenuItem — follow the delete-and-redeploy migration in [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md).

Verify it landed:

```bash
sf data query --use-tooling-api \
  -q "SELECT Id, DeveloperName, MasterLabel FROM UIBundle WHERE DeveloperName='ReactRetail' WITH USER_MODE" \
  -o jdo-oe0sdd
```

## Deployed apps

All three render in-org at the Salesforce App Domain (org `jdo-oe0sdd` / `storm-16a17dc388fbe6`):

| App | Serving URL |
|-----|-------------|
| React Retail | `https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactRetail` |
| React Wealth | `https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactWealth` |
| React Commercial | `https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactCommercial` |

All three apps default to live data (GraphQL for CRM, the `DcBridgeRest` Apex bridge for Data Cloud, and prompt-flow-backed Einstein/Agentforce summaries), with a per-domain mock fallback via `dataSource.ts`. Commercial adds a Company Intel 360 tab (ZoomInfo firmographics, BoardEx governance, MSCI ESG, SEC filings) and a book-level Delinquency Watch home panel.

Each cockpit is styled with the **Cumulus Aurora** design language (Apple SF Pro system-font typography, light-mode Aurora Glass) and renders native-style Salesforce chrome inside the React shell — an app-launcher waffle, multi-object global search, user menu, and notifications. Every persona also embeds **real Agentforce chat** via the Agentforce Conversation Client (a floating AI assistant), with an in-panel switcher across four employee agents (Cumulus Assistant, Financial Advisor, Data Cloud Agent, Analytics & Visualization).

In Retail, Wealth and Commercial V2, the Agentforce icon beside Notifications opens a dock. The workspace stays interactive as the banker changes pages, tabs and selected records. Configuration → Agents controls which active employee agents appear in each app. Configuration → AI models controls the generation model for banking actions.

The V2 drawer embeds one native Agentforce conversation for chat and HXL cards. It passes the app name, page type, object API name and selected record ID through the SDK’s `setContext` method. Leaving a record clears the record variables. When the Salesforce host does not acknowledge the handoff, the drawer offers **Copy record ID** for use in the same chat. In the November 20 live checks, all three V2 embeds in `jdo-oe0sdd` reached this fallback. A separate native Salesforce preview initialized with the four variables correctly identified the selected household. [Agentforce Conversation Client](https://developer.salesforce.com/docs/platform/accsdk/guide/acc-developer-guide.html)

The banker home turns AI briefs into **one-click actions**: generate/draft with Einstein (`AiGenerateRest` → `/ai/generate`, composed-first with a graceful fallback), and create records — tasks, meetings, emails, cases, follow-ups — through `CrmWriteRest` (`/crm/*`). Writes **refetch in place** (no spinner), so a task or meeting created from the page shows up immediately in its Overdue / Today / Upcoming bucket; the email recipient auto-fills from the client's Account record. The Tasks & Schedule table's detail popup is a **native-mirror `ScheduleDetailModal`** — Type, Comments, and system fields alongside editable, type-ahead Assigned To / Related To lookups, plus Mark Complete / Delete / create-follow-up quick actions.

Each cockpit also carries an in-app **Configuration** page (`/config`) where an admin picks which Agentforce model runs each generative action — from a **self-updating catalog** discovered by probing the org's live foundation models (there is no listing API) and cached on a `CommandCenterConfig__c` singleton via `CommandCenterConfigRest` (`/config/*`). Settings are org-level and shared; “Refresh models” requests a new availability check. The V2 Configuration page polls for completion and displays the most recent verification time.

The app is also **brand-themable per user**. A theming UI lets each user build, name, edit, and activate holistic **brand themes** — a multi-color logo palette (extracted from an uploaded/fetched logo, with a complementary-color suggestion), per-element/role color mapping, an optional dedicated **AI accent** as a third brand color, agent-bubble and aurora-wash colors, plus always-available fixed **Light/Dark** baselines — and pick an app-wide **display size** (font/UI scale). Theme *definitions* are org-shared; the *active theme* and *display size* are stored **per user** (UserId-keyed maps on the same `CommandCenterConfig__c` singleton), applied on load without blocking paint. All of it reads/writes through `CommandCenterConfigRest` brand-theming routes (`/config/themes`, `/config/active-theme`, `/config/display-size`, `/config/brand-logo`); the theming client and token machinery live in `_shared/src/theme/`.

The banker home ships **two layouts** behind a top-bar toggle: the original **Current** stacked list and a **Cockpit** command center. The cockpit brief opens with a personalized time-of-day greeting, an embedded **Right Now** next-action card, and a **Portfolio Pulse** strip; below it sit sparkline KPI vitals (Pipeline, Leads & Referrals, at-risk, active goals), a side-by-side Priority Queue + Recommended Actions, a tabbed customer-360 workspace panel that master-details off any row you click, and a supporting band. The cockpit is **de-duplicated and sidebar-first** — the KPI vitals, the Portfolio-Pulse header, and the left rail's section links all open search/filter/table **explorer modals** (rather than repeating content in bottom detail boxes); the classic view keeps its full-page sections. The **Priority Queue** is blended and dated — it merges each persona's signature risk signal (CSAT / credit / held-away) with open-opportunity and overdue-task items, each with a real due date, so it sorts into a genuinely mixed, ranked worklist. Commercial also folds in **intent surges, competitor research, new funding rounds and champion departures** (Demandbase, Harmonic, UserGems), and Wealth and Retail fold in **liquidity events** (UserGems). One of the 8 queue rows is held for the strongest of these when nothing else puts one there.

## Layout

```
React-Headless/
├── sfdx-project.json                    # sourceApiVersion 67.0, package dir named "ReactHeadless" (the project, not a bundle)
├── force-app/main/default/
│   ├── uiBundles/
│   │   ├── _shared/                     # non-deployed source library (@shared alias)
│   │   ├── ReactRetail/                 # Retail cockpit (live data)
│   │   ├── ReactWealth/                 # Wealth cockpit
│   │   ├── ReactCommercial/             # Commercial cockpit
│   │   └── React*V2/                    # Atlas build outputs from the corresponding persona
│   ├── lwc/accountRelationshipNetwork/   # Native Account record page graph
│   ├── applications/                    # CustomApplication per persona (uiBundle binding)
│   ├── objects/                         # CommandCenterConfig__c — org-level AI config + model cache + per-user brand-theme / display-size maps
│   ├── pages/                           # <App>Launcher VF pages — App Launcher bridge to the App Domain
│   ├── tabs/                            # <App>App CustomTabs — the waffle-menu tiles
│   ├── classes/AccountNetworkController.cls  # User-mode relationship checks for Lightning
│   ├── permissionsets/                  # Account_Network_Access + <App>_Access (app/tab/page access) + CommandCenterConfigAdmin (config FLS)
│   └── classes/                         # Apex REST bridges: DcBridgeRest (/dc/query), DcPromptRest (/dc/prompt), AiGenerateRest (/ai/generate), CrmWriteRest (/crm/*), CommandCenterConfigRest (/config/*) + ModelCatalogProbe
├── docs/                                # DEPLOYMENT_GUIDE.md, customer-360 inventory, plans
├── AGENTS.md                            # project-context primer
├── CHANGELOG.md
└── README.md
```
