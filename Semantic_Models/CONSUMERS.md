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

## In-org consumers (not findable by grep)

The Analytics agent, Coworker, Tableau Next dashboards and visualizations, and any saved SEMANTIC_VIEW queries live in the org, not in this repo. Check them in the org: list what uses each base model, then decide whether to repoint to `<Base>_Enriched`.
