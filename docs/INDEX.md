# JDO documentation hub

**JDO** (**Jose’s Demo Org**) is a monorepo of standalone Salesforce DX projects. Each subfolder with `sfdx-project.json` deploys independently.

**For business and semi-technical readers:** open a project’s **`docs/INDEX.md`** first—each package lists **deploy → setup → how-to** in plain language before deeper references.

## Start here

| Document | Purpose |
|----------|---------|
| [MONOREPO_OVERVIEW.md](MONOREPO_OVERVIEW.md) | Layout, clone paths, how projects relate |
| [COMPONENT_GUIDE.md](COMPONENT_GUIDE.md) | Every exposed LWC: purpose, targets, deep links |
| [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) | `sf project deploy` patterns and org aliases |
| [MOBILE_AND_FORM_FACTORS.md](MOBILE_AND_FORM_FACTORS.md) | Why Home does not show on phone; activation |
| [DIAGRAMS.md](DIAGRAMS.md) | Consolidated Mermaid diagrams (architecture) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Narrative + links to per-project architecture docs |
| [ARTIFACTS.md](ARTIFACTS.md) | Links to each project’s `artifacts.md` inventory |
| [THEME_CATALOG.md](THEME_CATALOG.md) | **Theme catalog & cookbook** — visual PDFs + palette/lifecycle/switcher contract for all `--wp-*` themed LWCs |

## Per-project documentation

**Plain-language entry point:** each project has **`docs/INDEX.md`** (what to read first, deploy, how-tos).

| Project | Doc index (start here) | README | Artifacts |
|---------|------------------------|--------|-----------|
| ACE_Context_Packs | [README](../ACE_Context_Packs/README.md) | [README](../ACE_Context_Packs/README.md) | [AGENTS.md](../ACE_Context_Packs/AGENTS.md) · [creating a pack](../ACE_Context_Packs/docs/CREATING_A_PACK.md) · [template](../ACE_Context_Packs/docs/PACK_TEMPLATE.md) · [testing](../ACE_Context_Packs/docs/TESTING_AND_VALIDATION.md) · [catalog](../ACE_Context_Packs/docs/PACK_CATALOG.md) · [gaps](../ACE_Context_Packs/docs/DATA_SOURCES_AND_GAPS.md) |
| Customer_Hydration | [INDEX](../Customer_Hydration/docs/INDEX.md) | [README](../Customer_Hydration/README.md) | [AGENTS.md](../Customer_Hydration/AGENTS.md) (artifact context) · [briefs](../Customer_Hydration/docs/BANKER_BRIEFS.md) |
| Customer_Documents | [DOCUMENTS](../Customer_Documents/docs/DOCUMENTS.md) | [README](../Customer_Documents/README.md) | [Artifacts](../Customer_Documents/docs/ARTIFACTS.md) · [generated PDFs](../Customer_Documents/documents/README.md) |
| Snowflake | [README](../Snowflake/README.md) | [README](../Snowflake/README.md) | [Artifacts](../Snowflake/docs/ARTIFACTS.md) · [Architecture](../Snowflake/docs/ARCHITECTURE.md) · [Processes](../Snowflake/docs/PROCESSES.md) |
| Snowflake_Cumulus_Common | [AGENTS](../Snowflake_Cumulus_Common/AGENTS.md) | [README](../Snowflake_Cumulus_Common/README.md) | [ROLLOUT](../Snowflake_Cumulus_Common/docs/ROLLOUT.md) — multi-org rollout runbook |
| Snowflake Cumulus Datasets (×13) | Plan-specific AGENTS.md per dir (e.g. [Plan 1](../Snowflake_Claritas_Demographics/AGENTS.md), [Plan 8](../Snowflake_MoneyGuidePro_FinancialPlans/AGENTS.md)) | [Plan 1 README](../Snowflake_Claritas_Demographics/README.md) | [Phase A migration](../Snowflake_Cumulus_Common/docs/ROLLOUT.md) |
| DC_PersonProfileWidget | [INDEX](../DC_PersonProfileWidget/docs/INDEX.md) | [README](../DC_PersonProfileWidget/README.md) | [artifacts](../DC_PersonProfileWidget/artifacts.md) |
| DC_BusinessProfileWidget | [INDEX](../DC_BusinessProfileWidget/docs/INDEX.md) | [README](../DC_BusinessProfileWidget/README.md) | [artifacts](../DC_BusinessProfileWidget/artifacts.md) |
| DC_Prediction_Model_LWC | [INDEX](../DC_Prediction_Model_LWC/docs/INDEX.md) | [README](../DC_Prediction_Model_LWC/README.md) | [artifacts](../DC_Prediction_Model_LWC/artifacts.md) |
| DC_Multiclass_Prediction_LWC | [INDEX](../DC_Multiclass_Prediction_LWC/docs/INDEX.md) | [README](../DC_Multiclass_Prediction_LWC/README.md) | [artifacts](../DC_Multiclass_Prediction_LWC/artifacts.md) |
| DC_AgentForce_Output_LWC | [INDEX](../DC_AgentForce_Output_LWC/docs/INDEX.md) | [README](../DC_AgentForce_Output_LWC/README.md) | [artifacts](../DC_AgentForce_Output_LWC/artifacts.md) |
| DC_AgentForce_Markdown_Renderer | [AGENTS](../DC_AgentForce_Markdown_Renderer/AGENTS.md) | [README](../DC_AgentForce_Markdown_Renderer/README.md) | [INTEGRATION_GUIDE](../DC_AgentForce_Markdown_Renderer/docs/INTEGRATION_GUIDE.md) — markdown + HTML rendering, Lightning Type wiring, security model |
| Cumulus_Assistant | [AGENTS](../Cumulus_Assistant/AGENTS.md) | [README](../Cumulus_Assistant/README.md) | Agentforce agent bundle for Cumulus Bank — consumes `c__markdownResponse` renderer |
| DC_Query_to_Table_LWC | [INDEX](../DC_Query_to_Table_LWC/docs/INDEX.md) | [README](../DC_Query_to_Table_LWC/README.md) | [artifacts](../DC_Query_to_Table_LWC/artifacts.md) |
| Web_Engagements_RT_Timeline | [README](../Web_Engagements_RT_Timeline/README.md) (no `docs/INDEX.md`; spec + plans in `docs/superpowers/`) | [README](../Web_Engagements_RT_Timeline/README.md) | [artifacts](../Web_Engagements_RT_Timeline/artifacts.md) |
| Narrated_Demo_Video | [README](../Narrated_Demo_Video/README.md) — pipeline, every tool and how to enable it | [Guide (HTML)](../Narrated_Demo_Video/narrated-demo-video-flow.html) · [PDF](../Narrated_Demo_Video/narrated-demo-video-flow.pdf) | [Agent install prompt](../Narrated_Demo_Video/INSTALL_AGENT_PROMPT.md) · [skill copy](../Narrated_Demo_Video/skill/narrated-demo-video/SKILL.md) · [prereq check](../Narrated_Demo_Video/scripts/check-prereqs.sh) |

**Diagrams & properties (per project):** open `docs/ARCHITECTURE.md` and `docs/COMPONENT_REFERENCE.md` inside each folder from the project **INDEX**.

## Guides inside projects

- **Deploy / how-tos:** `docs/DEPLOY.md` and `docs/HOW_TO.md` (all projects above except optional extras).
- **Flows:** `docs/FLOW_GUIDE.md` (Prediction, Multiclass, AgentForce Output). Person and Business profile widgets each have `docs/FLOW_GUIDE.md`. Query-to-Table has no Flow dependency.
- **Prompt Builder:** `docs/PROMPT_TEMPLATE_GUIDE.md` (Prediction, Multiclass).
- **Theming a new LWC:** read **[THEME_CATALOG.md](THEME_CATALOG.md)** first — it covers the `--wp-*` CSS contract, lifecycle canon (`_isConnected` / RAF / `_lastAppliedThemeKey`), the adapter pattern (`cockpitThemes.js`-style), switcher UI + meta.xml properties, and a copy-paste skeleton. Visual references: [widget_theme_catalog.pdf](assets/widget_theme_catalog.pdf), [widget_theme_palette_poster.pdf](assets/output/pdf/widget_theme_palette_poster.pdf).
- **Setup / requirements:** `docs/SETUP_GUIDE.md`, `docs/REQUIREMENTS.md` (AgentForce Output); `docs/SETUP_GUIDE.md` (Query to Table); `docs/SETUP.md` (Person Profile Widget).
- **Git / naming:** `docs/GIT.md` in each project.
