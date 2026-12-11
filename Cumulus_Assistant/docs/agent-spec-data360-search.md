# Agent Spec update: Data 360 content search

Status: draft for approval, 2026-12-11. Agent: `Cumulus_Assistant` in `jdo-gj9q5q` (active v52).

## Goal

Let the Cumulus Assistant answer from the Data 360 search indexes: client conversation summaries, meeting notes, CSAT feedback, KYC forms, the product catalog and brochures, uploaded bank documents and quarterly 10-Q filings. Today the agent reaches only one of them, the `Product_Offers` retriever.

## New action: `SearchCustomerContent`

| | |
|---|---|
| Target | `apex://DC_CustomerContentSearch` (NEEDS STUB, new class) |
| Inputs | `source` (required, one name from the allowlist below), `query` (required, the banker's question in plain words), `customerName` (optional), `currentRecordId`, `currentObjectApiName` (from variables), `maxResults` (optional, default 5, max 10) |
| Output | `result`: one JSON string `{status, message, source, results: [{text, score, reference}]}`. `reference` is the file name for documents and the record Id for CRM content. Errors come back as `status: "ERROR"` with a message, like `QueryCustomerData`. |

The Apex builds the SQL itself, and the agent never writes it:

```sql
SELECT c.Chunk__c AS text, v.score__c AS score, c.SourceRecordId__c AS reference
FROM vector_search(TABLE(<Index>_index__dlm), '<query>', '', <k>) v
JOIN <Index>_chunk__dlm c ON v.RecordId__c = c.RecordId__c
[JOIN <SourceDMO> s ON c.SourceRecordId__c = s.Id__c WHERE s.<ClientKey> IN (<client ids>)]
ORDER BY score DESC LIMIT <maxResults>
```

- Hybrid indexes use `hybrid_search(...)` and `hybrid_score__c`.
- Escaping: the query is escaped by doubling single quotes and capped at 500 characters.
- **Client-scoped sources** search with `k = 5000` and then filter to the client's IDs. A filter inside the search returned no rows, and a top-200 search missed most of a client's rows.
  - The IDs come from the same `$CLIENT_IDS` resolution as `QueryCustomerData`: the named client, or else the open Account.
  - To reuse it, I'll add a small public method to `DC_CustomerDataQuery`. Today it is private.
- **Document sources** use `k = 50` and have no client filter.
- **Execution:** the SQL runs through `DC_CustomerDataSource.execute`, the same Data 360 call as today. It does not pass through the `QueryCustomerData` guard, because the index and chunk tables aren't on its allowlist.

## Source allowlist: new custom metadata type `DC_Agent_Search_Source__mdt`

Fields:
- `Index_Name__c`
- `Search_Type__c` (Vector / Hybrid)
- `Source_DMO__c`
- `Client_Key_Field__c` (blank = document source)
- `Description__c` (sent to the agent so it can pick a source)

Adding a source later is one record.

| `source` | Index | Type | Chunks | Client filter |
|---|---|---|---|---|
| `Client_Conversations` | `InteractionSummary_Home` | Vector | 3,126 | `InteractionSummary_Home__dlm.AccountId__c` |
| `Meeting_Notes` | `Meeting_Note_c_Home` | Vector | 12 | `Meeting_Note_c_Home__dlm.Account_c__c` |
| `Client_Feedback` | `CSAT` | Vector | 28 | `CSAT__dlm.AccountId__c` (checked: Julie E Morris's rows) |
| `KYC_Forms` | `KYC_Hybrid` | Hybrid | 26 | none; the file name and text carry the client name |
| `Product_Catalog` | `Cumulus_Products` | Hybrid | 8,571 | none |
| `Product_Brochures` | `Financial_Products_Brochures` | Hybrid | 135 | none |
| `Bank_Documents` | `FileUDMO_SI` | Hybrid | 877 | none (corporate docs, OPERS, CFSCU, Meril, product offer files) |
| `Quarterly_Earnings` | `Quarterly_Earnings_10Q` | Vector | 143 | none |

Left out:
- `EAC_Documents`: 0 chunks.
- `KYC_Data`: duplicate of `KYC_Hybrid`, and its vector chunks include junk such as "html".
- `Quarterly_Earnings_10QPDF`: PDF copy of the same filings.
- Agent telemetry, Setup/Help, ADL, Travelers, NotebookAI and the two failed indexes.

## Agent changes (`Cumulus_Assistant.agent`)

1. **New subagent `Data360Search`** ("Search Bank Documents"). It has the `SearchCustomerContent` action only.
   - **Router description:** search bank documents, product brochures and the product catalog, uploaded files, KYC forms and 10-Q filings, and search a client's conversation summaries, meeting notes and CSAT comments for what was said.
   - **Instructions:**
     - Pick the one source that fits, or at most two, and pass the banker's question as `query`.
     - For client sources, pass `customerName` when the banker names a client.
     - Answer only from the returned text, and end with a Sources line listing the file names.
     - If nothing comes back, say so and try one other source that fits.
2. **`CustomerData360`** also gets `SearchCustomerContent`, so a follow-up such as "what did we discuss with her?" works without re-routing.
   - **Instruction sentence:** for what was said or written about a client (conversation summaries, meeting notes, CSAT comments), search `Client_Conversations`, `Meeting_Notes` or `Client_Feedback`. For counts, dates and scores, keep using `QueryCustomerData`.
3. **No changes** to `Product_Questions`, `Product_Offers`, `GeneralFAQ` or `Client_Insights`. Overlap with the product subagents is acceptable. The router picks by intent, and the existing ones keep working.

## Other metadata

- **Permission set:** add `DC_CustomerContentSearch` to `DC_CustomerData360_User`.
- **Tests:** `DC_CustomerContentSearchTest` uses the `DC_CustomerDataSource` test hooks. It covers SQL building per type, client scoping, escaping, an unknown source, a missing client and error passthrough.
- **Docs:** add a Data360Search section to `AGENTS.md` and `README.md`.

## Verification

1. Run `sf agent validate authoring-bundle --target-org jdo-gj9q5q`.
2. Preview with `--use-live-actions` using these utterances:
   - "What did we last discuss with Julie E Morris?" → CustomerData360 or Data360Search, `Client_Conversations`, with her summaries only.
   - "Show Julie Morris's KYC form details" → `KYC_Forms`.
   - "What is the intro APR on the home equity line of credit?" → `Product_Catalog` or `Product_Brochures`.
   - "What were Omega's operating cash flows in the 10-Q?" → `Quarterly_Earnings`.
   - "What is the Cumulus money market offer?" → `Bank_Documents`.
   - Regression check: "show trades for Omega, Inc." still goes to `QueryCustomerData`.
3. Publish and activate (v53) only after you approve. v52 stays as the rollback.

Work happens on a new branch off main, and the code goes through a PR.
