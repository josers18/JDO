# Consumers of the base models

The five base models are `Financial_Accounts`, `Transactions`, `Trades`, `Web_Engagements` and `CSAT_NPS_Model`. Each now has a `<Base>_Enriched` extension with AI context. Repointing a consumer to `<Base>_Enriched` is a decision for the user. No consumer file was edited.

## Search method

From the repo root (2026-12-15):

```
grep -rIl -e Financial_Accounts -e "\bTransactions\b" -e "\bTrades\b" -e Web_Engagements -e CSAT_NPS_Model \
  --include='*.agent' --include='*.json' --include='*.md' --include='*.ts' --include='*.tsx' --include='*.cls' .
```

The grep returned 91 files. 12 are this work's own files (`Semantic_Models/`, `.superpowers/`, `docs/superpowers/`), leaving 79. All but the two below were excluded because they match the words as table, DMO, subagent or dashboard names, not the semantic models (for example `Financial_Transactions_Generation`, `Customer_Hydration`, `Web_Engagements_RT_Timeline`, `Snowflake`, audits, old plans, and the `Financial_Accounts` subagent and `DC_Financial_Transactions_Summary` prompt in `Cumulus_Assistant`). A second search for `SEMANTIC_VIEW`, `semantic-data-models` and `query_semantic_data_model` found no consumer outside `Semantic_Models/`.

## Real consumers in the repo

None calls a base model through the SDM API, `SEMANTIC_VIEW` or an agent target. Two files reference a base model:

| File | Base model | Use | Repoint to |
|---|---|---|---|
| `sf-tableau-next/references/empirical-payloads.md` | `Transactions` | Sample payloads: the `Transactions` semantic model behind workspace `DC_Financial_Transactions_TE`. Reference material only. | `Transactions_Enriched` if the Tableau Next workspace is moved; user decision. |
| `React-Headless/docs/SNOWFLAKE_DATA_FIXES.md` | `Trades` | Records the 2026-10-26 repoint of the `Trades` model to `BT_Financial_Trades`. History only. | None needed. |

Checked and not a consumer: the `SemanticDataAnalysis` subagent in `Cumulus_Assistant` calls `analyzeSemanticData` with `targetEntityId="New_Semantic_Model_9fe1"`, a different model.

## In-org consumers (checked 2026-12-15, read-only)

**Tableau Next visualizations (`list_visualizations`, 158 total).** 22 are bound to a base model by `dataSource.name`:

| Base model | Visualizations | Workspace / dashboard |
|---|---|---|
| `Financial_Accounts` | 12 (plus 3 with no data source) | `Clara_s_Workspace` (Financial Accounts Dashboard, Dashboard test and others) |
| `Transactions` | 6 | `DC_Financial_Transactions_TE` (Transactions Dashboard) |
| `Trades` | 4 | `Trades` (Trades Dashboard) |
| `Web_Engagements` | none | The Web dashboards use `Web_Engagements_Extended_9fe`, a separate stand-alone model (no `baseModelApiName`), not the base |
| `CSAT_NPS_Model` | none | `CSAT_Dashboard` uses `CSAT_NPS_Model_Extended_9fe`, also stand-alone |

Dashboards and visualizations do not read AI context, and `_Enriched` adds nothing to a chart. The Tableau Next MCP is read-only, so they cannot be rebound from here, and rebinding a visual to another data source risks breaking its field references. They stay on the base models.

**Agentforce agents (Analytics and Visualization, Analytics Agent Concierge, Analytics Agent AutoSDM, DataQnAAgent).** Their `GenAiPlannerBundle` metadata was retrieved and searched. None names a base model; the actions take the model from the request (`analyze_data` selects the best match among all accessible models). There is nothing to rewire. `Cumulus_Assistant` already targets `New_Semantic_Model_9fe1` (see above).

**What decides which model an agent uses.** Auto-selection now sees both `Financial_Accounts` and `Financial_Accounts_Enriched` (likewise for the other four). The only lever that makes agents prefer the enriched model is to turn off `agentEnabled` on the base model, which is a PUT to the base. That write is not applied: it needs an explicit go-ahead and a backup (see `backups/`), and it also hides the base from agents that work today. A caller can always name the model: `analyze_data` with `targetEntityIdOrApiName="Financial_Accounts_Enriched"`.
