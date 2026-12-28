# ACE_Context_Packs

**Agentic Context Engine (ACE) context packs** for the Data 360 storm org `jdo-gj9q5q` (dataspace `default`). A context pack is a markdown file that tells an agent which customer data it can pull, as named *data needs* such as `openCases` or `recentTrades`. Data 360 matches each need to a real DMO and compiles it to SQL.

This folder holds the 19 packs built so far, the process for building more, and the lessons from getting them to compile. It has no Apex, LWC or `sfdx-project.json`. Packs are created through the Connect REST API, not metadata deploy.

| | |
|---|---|
| Org / dataspace | `jdo-gj9q5q` / `default` |
| API | `/services/data/v68.0/ssot/agentic/context-pack-definitions` |
| Packs | 19, all Active as of 2026-12-17, associated with the registered Enterprise Agent `Customer_Context_Agent` (memory on) |
| Profile DMO | `ssot__Individual__dlm` for every pack |
| Account key | CRM Account id (`001…`), passed as parameter `account_id` |

## How a pack gets built

```mermaid
flowchart LR
    A[Find candidate DMO] --> B[Profile columns and fill counts]
    B --> C[Check join to Account id]
    C --> D[Write pack markdown]
    D --> E[POST pack as Draft]
    E --> F[Wizard: Check for Matching Data]
    F -->|all needs Ready| G[Activate in UI]
    F -->|warning| H[Reword or trim columns]
    H --> I[PUT the Draft]
    I --> F
```

The wizard check and activation happen in the Data 360 UI. Only a person runs them. The API creates and updates Drafts.

Active is not the last step. A pack is used only once it is associated with a registered agent ([AGENT_MEMORY_REFERENCE.md](docs/AGENT_MEMORY_REFERENCE.md#1-a-pack-does-nothing-until-an-agent-uses-it)).

## Documentation

| Doc | Read it to |
|---|---|
| [docs/CREATING_A_PACK.md](docs/CREATING_A_PACK.md) | Build a new pack end to end: API calls, the verify-first routine, the wizard step |
| [docs/PACK_TEMPLATE.md](docs/PACK_TEMPLATE.md) | Copy the markdown template and the wording patterns that compile |
| [docs/TESTING_AND_VALIDATION.md](docs/TESTING_AND_VALIDATION.md) | Verify data before writing, read wizard results, fix each error code |
| [docs/PACK_CATALOG.md](docs/PACK_CATALOG.md) | See every pack: needs, source DMOs, join keys, account coverage |
| [docs/AGENT_MEMORY_REFERENCE.md](docs/AGENT_MEMORY_REFERENCE.md) | Understand Agent Memory itself: agent association, audience rule, limits, annotations, memory, registered agents in the org |
| [docs/AGENT_MEMORY_CONNECTIVITY.md](docs/AGENT_MEMORY_CONNECTIVITY.md) | Call the agent from code: the two External Client Apps, the JWT and a360 token flow, Beacon endpoints and headers, verified memory extraction |
| [docs/DATA_SOURCES_AND_GAPS.md](docs/DATA_SOURCES_AND_GAPS.md) | See which sources were rejected and why, and known source outages |
| [AGENTS.md](AGENTS.md) | Conventions and traps for AI agents working here |

## Folder layout

```
ACE_Context_Packs/
├── README.md
├── AGENTS.md
├── .env.example     template for the agent-connectivity variables (copy to .env, gitignored)
├── docs/            process, template, testing, catalog, gaps, Agent Memory reference and connectivity
├── packs/           one .md per pack, exported from the org (source of truth is the org)
└── tools/
    ├── q.py         run Data 360 SQL through `sf api request rest`
    └── prof.py      row count and per-column fill count for one or more DMOs
```

`packs/*.md` are exports of each pack's current text. The org is the source of truth. To change a pack, edit the file, PUT it (see [CREATING_A_PACK.md](docs/CREATING_A_PACK.md)), and re-export.

## Packs at a glance

| Group | Packs |
|---|---|
| Client segments | `Wealth_Client_Context`, `Retail_Client_Context`, `Commercial_Client_Context`, `Commercial_Market_Signals` |
| Accounts and money | `Financial_Accounts_Context`, `Trade_Activity_Context`, `Transaction_Activity_Context` |
| Service and sentiment | `Service_Case_Context`, `Customer_Satisfaction_Context`, `Interaction_History_Context` |
| Sales and marketing | `Lead_Context`, `Opportunity_Pipeline_Context`, `Marketing_Engagement_Context`, `Campaign_Membership_Context` |
| Relationships and profile | `Household_Relationships_Context`, `Client_Goals_Context`, `Account_Profile_Context`, `Contact_Points_Context` |
| Knowledge | `Product_Knowledge` (parameter `query`, not an account) |

Details per pack are in [docs/PACK_CATALOG.md](docs/PACK_CATALOG.md).

## Prerequisites

- `sf` CLI authenticated to `jdo-gj9q5q` (`sf org display --target-org jdo-gj9q5q`).
- Python 3.11+ for the helpers in `tools/` (stdlib only). Run them with `python3 -I`.
- Permission to run **Check for Matching Data** and activate packs in Data 360 Setup.
- For code that calls the agent: copy [`.env.example`](.env.example) to `.env` and fill in the placeholders. `.env` is gitignored. The External Client Apps and token flow are in [docs/AGENT_MEMORY_CONNECTIVITY.md](docs/AGENT_MEMORY_CONNECTIVITY.md).
