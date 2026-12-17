# Data sources and gaps

What was checked and rejected, so nobody re-investigates. Counts are from live queries on 2026-12-17.

## Rejected sources

| Source | Why |
|---|---|
| `BT_Business_Product_Recommendations`, `BT_Personal_Product_Reco_Training` | Synthetic ids like `B-000001`, no account join |
| `Attrition_Results` (4 accounts match), `Predicted_CSAT_Output` (3), `CSAT__dlm` (synthetic ids, 33) | Don't join to real accounts. Use `CSAT_Snowflake__dlm` for CSAT |
| `CSAT_Prediction_Input__dlm` (36,251 rows) | Model inputs (complaint count, escalated cases), not scores |
| `BT_ESRI_GEO_Footprint` | No account id |
| `ssot__CalendarEvent__dlm` (6,377) | `ssot__RelatedAccountId__c` and `ssot__OwnerId__c` are empty |
| `Offer_Feedback_Event__dlm` (151) | Keyed by `IndividualId`, thin |
| `ssot__EmailMessage__dlm` (28,962), `ssot__Activity__dlm` (35,371) | Emails are IBM scheduler debug logs with no Case or Account link; activities are those emails plus the calendar events |
| `ssot__ConversationEntry__dlm` (4,545), `ssot__VoiceCall__dlm` (32), `ssot__Conversation__dlm` (0) | Payloads are JSON system events, not spoken text; entries don't join to a call or Account |
| `ssot__CardAccount__dlm` | Attached to deposit and loan accounts; merchant-like names |
| `ssot__PartyIdentification__dlm` | Likely sensitive KYC data; not built |
| Tiny or empty | `ssot__OpportunityInfluence` (0), `ssot__AccountRelationship` (0), `ssot__EmailEngagementScore` (0), `ssot__Household` (1), `ssot__OpportunityContact` (43), `Marketing_Campaigns` (28), `ssot__LeadEngagement` (0), `FinancialCustodianAdvisor_std` (0), `ssot__PartyFinancialAsset` (1), `ssot__SurveyResponse` (0), `ssot__PersonalizationDecision` (0), `ssot__ProductOrderEngagement` (0), `ssot__Quote` (14), `ssot__PartyFinancialLiability` (281), `ssot__FinancialHolding` (1,291), `ssot__FinancialSecurity` (56) |
| Query errors | 11 tables, including `ssot__VoiceCall`, `ssot__Activity` (when queried by name in a batch), `ssot__RecordAlert`, `ssot__Referral`; not investigated |

## Voice transcripts and call content

Not available in Data Cloud. Call sentiment comes from `BT_Gong_Call_Sentiment` and is already in the Retail and Commercial packs. Small sentiment tables `eMoney_AI_Sentiment__dlm` (1,212 rows) and `eMoney_Verbatim_Sentiment__dlm` (1,220) were not checked for an account key.

## Databricks outage

A query on `ssot__FinancialAccountTransaction__dlm` failed with `INTERNAL: error communicating with foreign data source`. A DMO query reads every DLO mapped into it, so one dead source fails the whole query.

| DLO | Source | State |
|---|---|---|
| `Financial_Transactions_BT_Snow__dll` | Snowflake | Works, 3,173,670 rows |
| `FinancialAccountTransaction_Home__dll` | CRM | Works, 0 rows |
| `Financial_Transactions_DataBricks__dll` | Databricks | Fails |

The Databricks connection `9cgam0000003iVxAAI` shows `Active`, but its test returns `CONNECTORS_FRAMEWORK_TEST_FAILED`: "The request could not be processed by the warehouse." Most likely a stopped warehouse or changed credentials. The owner removed the Databricks mapping from the DMO; `Transaction_Activity_Context` was built afterwards.

Still failing: `Transactions__dlm` (fed only by the Databricks `transactions_jl` DLO) and `GCP_Transactions__dll` (BigQuery, a different error). No pack uses them.

Diagnosis routine: `SELECT COUNT(*)` on each mapped DLO (`<name>__dll`) separately, then run the connection test (`POST /ssot/connections/<id>/actions/test`).

## Ideas not yet built

- `Knowledge_Articles_Context` (`ssot__KnowledgeArticleVersion__dlm`), `Product_Catalog_Context` (`ssot__Product`, `ssot__ProductCatalog`, `ssot__OfferProduct`), `Agent_Conversation_History_Context` (`ssot__AiAgentSession`), and `ssot__FinancialAccountFee__dlm` as a new `Financial_Accounts_Context` need. None profiled.
- Insurance (`ssot__InsurancePolicy__dlm`, 39,658 rows) was skipped at the owner's request.
