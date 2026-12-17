# Testing and validation

There is no unit-test suite for packs. Validation has three layers: verify the data before writing, run the wizard check, and read the result back.

## 1. Verify before you write

Do the profile and join checks in [CREATING_A_PACK.md](CREATING_A_PACK.md#2-profile-the-columns). Done right, this removes almost every wizard failure. The failures this project hit all came from skipping one of these checks.

Checklist:

- [ ] Row count and fill count per column (`tools/prof.py`).
- [ ] No empty-string columns (`WHERE col <> ''`).
- [ ] The key joins to `ssot__Account__dlm.ssot__Id__c` (or the documented path), with a distinct-account count.
- [ ] Rows per account (min, max), to choose the `Limit`.
- [ ] Real values for any filter column (`GROUP BY`).
- [ ] The source is not federated and down (a `SELECT COUNT(*)` on the DLO returns).

## 2. Wizard check (a person runs it)

**Check for Matching Data** reads each need and returns **Ready** or **Warning**. A pack is healthy when it reads "N of N data needs ready". The check takes 1 to 3 minutes and can time out. It needs Salesforce Catalog, Metadata Knowledge Graph and Semantic Enrichments, and the stream mappings must put the data in the catalog. Only after that does the API show `draftDataNeeds`.

## 3. Read back

`GET …/context-pack-definitions/<name>?dataspaceName=default`. Compare `publishedRawContent` and `draftRawContent` after a PUT, and confirm `contextPackStatus`.

## Wizard errors and fixes

| Symptom | Cause | Fix |
|---|---|---|
| Whole pack compiles to one failed `document` need | Profile DMO is `UnifiedIndividual__dlm` | Use `ssot__Individual__dlm` and recreate the pack |
| `INVALID_PARAM_BINDING` | `{profile}` annotation on an account-keyed parameter. POST accepts the text (re-tested 2026-12-17 on a deleted throwaway Draft), so it only fails at the wizard check | Remove the annotation |
| `WAII_ERROR` HTTP 500 | A requested column exists on the DMO but has no physical data | Verify with `COUNT(col)`; drop the column. `Lead_Context` lost `ssot__LeadScore__c`, `ssot__ExpressedInterestText__c`, `ssot__PotentialValueAmt__c` and `ssot__LastActivityDate__c` this way |
| `NOT_A_SELECT` | Wording the matcher turned into a non-SELECT; can be transient | Reword to match a need that compiled. `Retail_Client_Context.callSentiment` passed after using Commercial's column list |
| `WAII_NO_SQL` | The matcher distrusts a flag filter and drops requested fields | Filter on text values instead. `ssot__IsClosed__c` is null on 2,084 opportunities, so `Opportunity_Pipeline_Context` filters on the stage name |
| "We couldn't find data for this need" | Description too general, or a join with unqualified columns | Name the object and fields; qualify every column with its table and state the join on both sides |
| `INTERNAL: error communicating with foreign data source` on a query | A federated DLO mapped into the DMO is unreachable | See [DATA_SOURCES_AND_GAPS.md](DATA_SOURCES_AND_GAPS.md#databricks-outage). Remove the dead mapping or fix the connection |
| `FieldSourceTargetMap not found` when creating a relationship | Field not mapped yet | Map the DLO column to the DMO field first, then create the relationship |

## Per-pack results (2026-12-17)

All 19 packs reached all-needs-Ready and were activated by the owner. First-pass failures worth remembering:

| Pack / need | First result | Resolution |
|---|---|---|
| `Retail_Client_Context.callSentiment` | `NOT_A_SELECT` | Reworded to Commercial's column list |
| `Lead_Context.leadProfile` | `WAII_ERROR` 500 twice | Trimmed four columns with no physical data |
| `Opportunity_Pipeline_Context.openOpportunities` | `WAII_NO_SQL` | Stage-name filters; dropped `ssot__ExpectedRevenueAmount__c` and `ssot__IsWon__c` |
| `Financial_Accounts_Context.ownedFinancialAccounts` | Warning, no data found | Qualified columns, explicit join |
