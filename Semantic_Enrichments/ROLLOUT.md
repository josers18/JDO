# JDO rollout record · 16 December 2026

[Open Semantic Enrichments in the demo org](https://storm-16a17dc388fbe6.demo.lightning.force.com/lightning/n/standard-SemanticContext) · [Read all 54 rules](CATALOG.md) · [Operator guide](OPERATIONS.md)

## What changed

| Stage | Added | List total | Validation |
| --- | ---: | ---: | --- |
| Baseline | 0 | 31 | Captured the existing list privately. Reviewed existing customer transaction lookup, posted spend and card eligibility rules for overlap. |
| Predicted CSAT pilot | 1 | 32 | Confirmed object scope, active status, noncritical setting, three lookup phrases and no warnings. |
| Remaining business guidance | 27 | 59 | Checked field spelling and model membership against object metadata. |
| Search guidance | 17 | 76 | Grouped 24 index definitions by source DMO. Checked the original 31 entries again. |
| Graph and insight guidance | 9 | 85 | Matched seven root DMOs to 12 graphs and verified the dimensions and measures of three calculated insights. |

The final independent read in a fresh session returned the following output with exit code 0.

```text
31 baseline statements unchanged
85 org statements, 0 missing
```

All 54 additions were enabled, noncritical and free of reported warnings. The verifier compared normalized text, exact scope, expected tag membership and ordered lookup phrases. The baseline comparison also checked every original object for deep equality. The 85 total includes the original entries regardless of status. No model, index, graph, agent or permission changes were made.

The rollout manifest SHA-256 was `efa5bb9c5b4437f03ce5c0723cd23c9f75ff2f5fcc8889a613ef3cc754fd463f`. This record describes the rollout snapshot. Run verification again to check current state. The raw baseline, browser sessions and Salesforce responses stay outside Git.

## How sources were selected

The inventory returned 681 DMOs, 727 DLOs, 275 calculated insights, 41 semantic models, 24 search indexes and 12 graphs. The org listed four data spaces. These counts describe the API responses for this session. They do not establish exhaustive coverage across data spaces. We selected 50 source DMOs and referenced ten business models. An object can have separate business, search and graph guidance.

| Questions | Model references | Distinction to preserve |
| --- | --- | --- |
| Spending, cash, credit, loans and investments | `Transactions_Enriched`, `Financial_Accounts_Enriched` | Posting and activity dates differ. Balance snapshots repeat. |
| Trades | `Trades_Enriched` | The model uses `BT_Financial_Trades__dlm`. Account_DataGraph includes `Financial_Trades__dlm`. Reconcile coverage and identifiers before combining them. |
| Satisfaction and loyalty | `CSAT_NPS_Model_Enriched`, `eMoney_Advisor_Loyalty_SDM` | Keep survey scores, forecasts, verbatims and NPS separate. A date and a score joined by account alone can refer to different observations. |
| Digital engagement and offers | `Web_Engagements_Enriched`, `Engagement_Offers_Enrichment` | Sessions, clicks, eligibility, acceptance and conversion are different events. |
| Company, risk and household context | `Business_Firmographics_Signals`, `Risk_Credit_Enrichment`, `Wealth_Household_Enrichment` | Preserve the date, source and uncertainty of each signal. A screening flag requires review. |

## Discovery and references

Salesforce describes how to [enable Data Q&A](https://help.salesforce.com/s/articleView?id=data.c360_a_enable_data_qna_agent.htm&language=en_US&type=5), [create an enrichment](https://help.salesforce.com/s/articleView?id=data.c360_a_create_semantic_enrichment.htm&language=en_US&type=5) and [manage existing statements](https://help.salesforce.com/s/articleView?id=data.c360_a_manage_semantic_enrichments.htm&language=en_US&type=5). The creation flow in this org used **New → Object → Semantic statement → Create**. The beta UI can differ from the documentation.

Discovery in Headless 360 JDO MCP and the REST, Tooling and Metadata catalogs did not identify a supported public creation operation for this feature. Search indexes, semantic model APIs and the Data Q&A question action serve different purposes. Lightning requested `SemanticContextController.getSemanticStatements` for reads and `getDMOs` and `getDLOs` for the picker. These are observed UI implementation details. The script uses the visible form for writes and inspects the list response for verification.

The following read paths were used under `/services/data/v68.0/ssot/`. They are inventory references. None of these paths is used to create an enrichment.

| GET path | Evidence to inspect |
| --- | --- |
| `data-spaces` | Available spaces and intended scope |
| `metadata?entityType=DataModelObject` or `DataLakeObject` | Object API names, fields and types |
| `metadata?entityType=CalculatedInsight` | Dimensions and measures |
| `semantic/models` and `semantic/models/{apiName}/data-objects` | Model names and source membership |
| `search-index` | Index developer name, search type and source DMO |
| `data-graphs/metadata` | Root keys and related objects |
| `machine-learning/retrievers` | Retriever inventory only. Page totals varied between reads, so no total or agent routing claim is made. |

Follow pagination and check totals again when refreshing. The [answer-quality checks](README.md#check-answer-quality) remain an acceptance plan. The rollout confirmed storage and settings. Retrieval and generated answers still require evaluation.
