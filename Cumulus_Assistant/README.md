# Cumulus_Assistant

The Cumulus Bank Agentforce agent definition + the GenAiFunctions that drive it. Renders responses through the sibling `DC_AgentForce_Markdown_Renderer/` project.

<div align="center">

[![Salesforce DX](https://img.shields.io/badge/Salesforce-DX-00A1E0?style=for-the-badge&logo=salesforce&logoColor=white)](https://developer.salesforce.com/developer-centers/salesforce-dx)
[![API Version](https://img.shields.io/badge/API_Version-66.0-181717?style=for-the-badge)](sfdx-project.json)
[![Agent](https://img.shields.io/badge/Agentforce-Cumulus_Assistant-2EA44F?style=for-the-badge)](force-app/main/default/aiAuthoringBundles/Cumulus_Assistant/Cumulus_Assistant.agent)

</div>

---

## What's in the box

| Path | Purpose |
|------|---------|
| `aiAuthoringBundles/Cumulus_Assistant/Cumulus_Assistant.agent` | 3.7K-line Agent Script defining the Cumulus Bank assistant — agent_router subagent, 18+ topic subagents, action wirings, prompts, knowledge config. |
| `aiAuthoringBundles/Cumulus_Assistant/Cumulus_Assistant.bundle-meta.xml` | Bundle metadata: `bundleType=AGENT`. Do not pin a `<target>` to a published version; it blocks deploys. |
| `genAiPromptTemplates/Product_Feature_Brochure.genAiPromptTemplate-meta.xml` | The brochure prompt behind `DC_Product_Feature_Brochure`. Version 21 (active) grounds on the `Cumulus_Products` retriever (20 results) and the `Product_Offers` retriever over `FileUDMO_SI` (10 results). It leads with standard terms, always gives the standard rate or APY before a campaign rate, and gives campaign offers in the past tense with their window. Version 20 is the rollback. |
| `genAiFunctions/DC_Product_Offers/` | GenAiFunction wrapping the `Product_Offers` retriever. Output `promptResponse` is typed `c__markdownResponse` so Agentforce auto-routes it through the markdown renderer. |
| `classes/DC_CustomerData*.cls` | Apex behind the `CustomerData360` subagent: `DC_CustomerDataDescribe` (find tables and columns), `DC_CustomerDataQuery` (run guarded SQL), `DC_CustomerDataSource` (allowlist and Data 360 SQL), `DC_CustomerDataTest`. `classes/DC_ClientFinancialSummary.cls` is the typed action behind the financial summary card, with `lightningTypes/dcClientFinancialCard` and `uiWidgets/dcClientFinancialCard` (HXL, needs API v67+). `classes/DC_ContactPoints.cls` is the same for the contact points card (`lightningTypes/dcContactPointsCard`, `uiWidgets/dcContactPointsCard`). `QueryCustomerData` returns rows only; the earlier table card (`DC_QueryTable`, `dcQueryTableCard`) was removed from the repo and from `jdo-gj9q5q`. |
| `classes/DC_CustomerContentSearch.cls` + `objects/DC_Agent_Search_Source__mdt/` | `SearchCustomerContent` action behind the `Data360Search` subagent, and the allowlist of 8 Data 360 search indexes it may search (hand-written `DC_Agent_Search_Source.*` records). Test: `DC_CustomerContentSearchTest`. |
| `classes/DC_KnowledgeSearch.cls` | `SearchKnowledgeArticles` action behind `GeneralFAQ` and `Product_Questions`: SOSL over online FAQ and KCS Knowledge articles. Test: `DC_KnowledgeSearchTest`. |
| `objects/DC_Agent_Data_Source__mdt/` + `customMetadata/` | Allowlist of the 140 customer-ready DMOs the subagent may query. Generated, do not hand-edit. |
| `scripts/generate_dc_agent_data_source.py` | Regenerates the allowlist records from the DataCloud_Inventory workbook. |
| `scripts/summarize_suite_results.py` | Prints Testing Center results per case and flags any `output_validation` score below 5. |

## Agent surface

The Cumulus Assistant is an **AgentforceEmployeeAgent** template targeted at Cumulus Bank employees: wealth advisors, retail bankers, commercial bankers, and treasury managers. It routes user input through 18+ topic subagents covering Case creation, communication, post-meeting follow-up, general CRM, proactive notifications, sales record creation, web search, client meetings, personalized recommendations, record management, product Q&A, FAQs, financial accounts, client insights, referrals, product offers, semantic data analysis, and customer data from Data 360.

Agent Script details live in `Cumulus_Assistant.agent` — too large to summarize here. Open the file and search for `start_agent agent_router:` for the routing logic.

The bundle matches the live `Cumulus_Assistant.v68` in the storm org (`jdo-gj9q5q`), active since 2026-12-15; v67 is the rollback. The `agent_router` subagent runs on `sfdc_ai__DefaultSalesforceKoaExpress` (it previously used the Einstein HyperClassifier), and the rest of the agent runs on `sfdc_ai__DefaultGPT56Luna` through a top-level `model_config`. A `config.runtime` block turns on streaming, thought chunks, citations and groundedness, and `reset_to_initial_node`, so every turn is routed again, and leaves `user_skills` off.

## Customer Data 360 subagent

`CustomerData360` answers questions about a client's customer-ready Data 360 data that is not a CRM record or a risk metric, such as web engagement, marketing engagement, trades and propensity scores. It works in two steps:

1. **`DescribeCustomerData`** (`apex://DC_CustomerDataDescribe`) takes a keyword, matches it against the allowlist, and returns up to 8 tables with their columns. It reads the columns by running `SELECT * ... LIMIT 1` on each table.
2. **`QueryCustomerData`** (`apex://DC_CustomerDataQuery`) runs one read-only SELECT and returns up to 200 rows as JSON. It rejects any statement that is not a SELECT/WITH, contains a write keyword, a second statement, quoted identifiers or comments, uses `SELECT *`, names a table outside the allowlist, or asks for `LIMIT` above 200. It adds `LIMIT 200` when there is no trailing limit.

To scope a query to the client on the open Account, the agent writes `IN ($CLIENT_IDS)`. The query class looks up the account's unified profile in `UnifiedLinkssotAccountAcc__dlm` and replaces the token with the linked source record IDs, quoted. Identity resolution can merge accounts from other Salesforce connectors into one profile, so Account IDs are kept only when they come from the open account's own connector. If the profile links another account from that connector, the query is refused rather than widened.

The subagent instructions route common questions to the right table and client key, because the wrong table or key returns no rows without an error:

| Question | Table | Client filter | Notes |
|---|---|---|---|
| Web page views and engagement | `CumulusWeb_Engagements__dlm` | `deviceId__c IN ($CLIENT_IDS)` | Every row is already a web interaction, so do not filter on `eventType__c` (only value `webInteractions`) or `category__c`. `ssot__WebsiteEngagement__dlm` and `Real_Time_Web_Engagements__dlm` have no `deviceId__c` and return no rows. |
| Trades | `BT_Financial_Trades__dlm` | `account_id__c IN ($CLIENT_IDS)` | `Financial_Trades__dlm` is a small older subset. |
| Marketing and email engagement | `Marketing_Engagements__dlm` | `account_id__c IN ($CLIENT_IDS)` | `engagement_type__c` is Sent, Delivered, Opened or Clicked. |
| Older campaign sends | `Marketing_Campaigns__dlm` | `AccountID__c IN ($CLIENT_IDS)` | Columns `Send_Date__c`, `Campaign_Name__c`, `Product_Name__c`, `Email_Action__c`. |

The keys, columns and values were checked against live data for one client. Add a row here and a matching sentence in the `CustomerData360` instructions when another data family gets routed wrong.

The allowlist (`DC_Agent_Data_Source__mdt`) holds the DMOs marked **Ready** on the `Customer-Facing DMOs` sheet of the DataCloud_Inventory workbook, minus the `Content` and `Vector_Embedding` categories. It keeps the agent on customer-ready data; it is not a security boundary. Data 360 SQL runs with the user's Data Cloud permissions, so any user who can reach the agent can query any allowlisted table for any client.

Regenerate the allowlist after the inventory changes. The script reads `../DataCloud_Inventory/output/jdo-gj9q5q/data_stream_inventory.xlsx` unless you pass another workbook path, and replaces every record in `customMetadata/`:

```bash
python3 -I scripts/generate_dc_agent_data_source.py
```

## Data360Search subagent

`Data360Search` (label "Search Bank Documents") answers from the org's Data 360 search indexes: what a KYC form, uploaded bank or partner document, product sheet, brochure or 10-Q filing says, and what was said in a client's conversation summaries, meeting notes or CSAT comments. `CustomerData360` uses the same action for what was said or written about a client, and keeps `QueryCustomerData` for counts, dates and scores. Each of the two subagents can hand off to the other.

**`SearchCustomerContent`** (`apex://DC_CustomerContentSearch`) takes `source`, `query`, `customerName`, `currentRecordId`, `currentObjectApiName` and `maxResults` (1 to 10, default 5). It returns one JSON string `{status, message, source, results:[{text, score, reference}]}`. The agent never writes the SQL. The class builds the query below from the source's custom metadata record:

```sql
SELECT c.Chunk__c AS text, v.score__c AS score, c.SourceRecordId__c AS reference
FROM vector_search(TABLE(<Index>_index__dlm), '<query>', '', <k>) v      -- hybrid_search / hybrid_score__c for Hybrid sources
JOIN <Index>_chunk__dlm c ON v.RecordId__c = c.RecordId__c
[JOIN <Source DMO> s ON c.SourceRecordId__c = s.Id__c WHERE s.<client key> IN (<client IDs>)]
ORDER BY score DESC LIMIT <n>
```

Client sources are limited to the client's linked source IDs, resolved the same way as `$CLIENT_IDS` (`DC_CustomerDataQuery.clientIds`). The filter runs after the search, so client sources search 5,000 candidates and document sources 50. A query that prefilters inside the search returned no rows. The query is whitespace-normalized, capped at 500 characters and escaped. Index and field names from the metadata must match `^[A-Za-z0-9_]+$`. Results are HTML-unescaped, scores are rounded to 3 places, and file paths are shortened to the file name.

The allowlist is `DC_Agent_Search_Source__mdt` (`Index_Name__c`, `Search_Type__c`, `Source_DMO__c`, `Client_Key_Field__c`, `Description__c`). The allowlist generator deletes only `DC_Agent_Data_Source.*` records, so these hand-written records survive regeneration.

| Source | Index | Search | Client key |
|---|---|---|---|
| `Client_Conversations` | `InteractionSummary_Home` | Vector | `InteractionSummary_Home__dlm.AccountId__c` |
| `Meeting_Notes` | `Meeting_Note_c_Home` | Vector | `Meeting_Note_c_Home__dlm.Account_c__c` |
| `Client_Feedback` | `CSAT` | Vector | `CSAT__dlm.AccountId__c` |
| `KYC_Forms` | `KYC_Hybrid` | Hybrid | none |
| `Product_Catalog` | `Cumulus_Products` | Hybrid | none |
| `Product_Brochures` | `Financial_Products_Brochures` | Hybrid | none |
| `Bank_Documents` | `FileUDMO_SI` | Hybrid | none |
| `Quarterly_Earnings` | `Quarterly_Earnings_10Q` | Vector | none |

Left out: `EAC_Documents` (empty), `KYC_Data` (unreadable chunks; `KYC_Hybrid` covers the same forms) and `Quarterly_Earnings_10QPDF` (same filings as the HTML index). KYC search for one client also returns other clients' forms, so the instructions tell the agent to use only passages whose file name is that client's form. The 10-Q indexes have no keyword index (`hybrid_search` fails on them), and a statement table can rank below the top 5, so the agent retries once with `maxResults` 10 and a shorter query before trying another source.

## Knowledge article search

`GeneralFAQ` answers bank policy, procedure and how-to questions (disputes, lost or stolen cards, fraud, KYC, Regulation D, wires, direct deposit, power of attorney) from the org's Salesforce Knowledge articles, and ends with a Sources line of article titles and numbers. When no article answers, it hands off to `Data360Search`. `Product_Questions` tries the product brochure first, then the articles (for example how a client applies or which documents are needed), then `Data360Search`. For a question about the bank's options, services, fees or rules in general rather than one named product, such as overdraft protection options, it searches the articles as well and leads with the article answer. When the brochure answer for a named product says the figure asked for is not captured, it hands off to `Data360Search` instead of answering with the gap. For a product rate, fee or term, `Data360Search` retries `Product_Catalog` with the terms written out ("introductory", not "intro"), then searches `Bank_Documents`. Since v63, `Product_Questions` answers from the brochure whenever it already gives the figure asked for, even when the banker says to search the product catalog. Since v64, it keeps the brochure's standard rate or APY before any campaign rate, even when asked only for the promotional rate. Since v66, it always searches the articles for which documents are needed or how a process works, and leads with the article when one covers it, even when the brochure covers it too. Since v67, neither `Product_Questions` nor `Data360Search` asks which product or type the banker means when the question or conversation already names a product or a kind of product, such as commercial loans. Since v68, `Product_Questions` ends its reply with the brochure's closing line and never with a question. `Data360Search` also searches `Bank_Documents` for an APY, credit, bonus or discount, without asking the banker first. Neither offers to escalate to a live agent.

**`SearchKnowledgeArticles`** (`apex://DC_KnowledgeSearch`) takes `query` (key words) and `maxResults` (1 to 5, default 3). It returns one JSON string `{status, message, articles:[{articleNumber, title, type, question, answer, url}]}`.

- One SOSL `FIND ... IN ALL FIELDS RETURNING Knowledge__kav(...) WITH USER_MODE`, limited to `PublishStatus = 'Online'`, `Language = 'en_US'` and the `SDO_Knowledge_FAQ` and `SDO_Knowledge_KCSArticle` record types. Articles with no record type, drafts and archived versions are left out.
- The query is reduced to words (SOSL operators and reserved characters dropped, 200 characters max). If all the words together find nothing, it retries with `OR` between them.
- FAQ answers come from `FAQ_Answer__c`. KCS articles leave that field empty, so their answer is `Issue`, `Cause` and `Resolution`, labelled and joined. HTML is stripped and each answer is capped at 4,000 characters.

The org has no data library indexing `Knowledge__kav`, so the standard knowledge action would not find these articles; SOSL runs as the banker and respects their article access. Bankers need Knowledge read access as well as the permission set.

## Cross-project dependency

The `DC_Product_Offers` GenAiFunction's `output/schema.json` types `promptResponse` as `c__markdownResponse`. That type is owned by sibling project `DC_AgentForce_Markdown_Renderer/` (Lightning Type + LWC). **Deploy the renderer project FIRST**, otherwise this project's deploy will fail at the type lookup.

## HXL record cards

Cumulus Assistant v27 in the banking org (`jdo-oe0sdd`) routes a single household, company, lead or deal overview to the corresponding GeneralCRM snapshot. A named record or explicit ID takes precedence over the open page. Analytical, transaction and activity questions keep their dedicated actions.

| Action | Output type | Card action |
|---|---|---|
| `get_lead_snapshot` | `c__afd360LeadSnapshotCard` | Plan outreach |
| `get_account_snapshot` | `c__afd360AccountSnapshotCard` | View largest open deal |
| `get_opportunity_snapshot` | `c__afd360OpportunitySnapshotCard` | Plan follow-up |
| `create_task` | `c__afd360CreateTaskCard` | Review completion |

The V2 client supplies the four external conversation variables `currentAppName`, `currentPageType`, `currentObjectApiName` and `currentRecordId` through the native conversation client when its host supports context passing. An explicit ID also works in the same conversation. The Apex actions, widgets and Lightning types are owned by `../AFD360_Utilities/salesforce/`. To roll back the banking agent, activate v26 in `jdo-oe0sdd`. Widget definitions are deployed separately.

## Deploy

```bash
# Step 1: deploy the renderer (creates the Lightning type)
cd ../DC_AgentForce_Markdown_Renderer
sf project deploy start --source-dir force-app --target-org my-org --wait 10

# Step 2: deploy this project (agent, GenAiFunction, Apex, allowlist) and run its Apex tests
cd ../Cumulus_Assistant
sf project deploy start --source-dir force-app --target-org my-org --wait 30 \
  --test-level RunSpecifiedTests --tests DC_CustomerDataTest --tests DC_CustomerContentSearchTest --tests DC_KnowledgeSearchTest
```

The agent bundle is large (~3.7K lines) — deploys take longer than typical metadata. Allow a 10+ minute wait window. Assign the `DC_CustomerData360_User` permission set (Apex class access to the `DC_CustomerData*`, `DC_ClientFinancialSummary`, `DC_ContactPoints`, `DC_CustomerContentSearch` and `DC_KnowledgeSearch` actions) to each user who uses the agent. Data Cloud query access is a separate grant. Without both, the subagent's actions fail at runtime.

## Testing

The Apex tests (`DC_CustomerDataTest`, `DC_CustomerContentSearchTest`, `DC_KnowledgeSearchTest`) run with the deploy above.

The Testing Center suite `Cumulus_Assistant_Knowledge_Search` tests the published agent with ten questions on Julie E Morris's Account: a credit card dispute, Regulation D limits, mortgage pre-approval documents, "How can she apply?" after a commercial loans answer, the same question after an answer that lists several commercial loans, overdraft protection options, the HELOC intro rate, the OPERS 2026 investment program costs, which only `Bank_Documents` holds, the 6-month CD promotional APY and the auto loan closing credit, which only the offer PDFs in `Bank_Documents` hold. Its spec is `tests/Cumulus_Assistant-testing-center.yaml`, and the deployed definition is `aiEvaluationDefinitions/Cumulus_Assistant_Knowledge_Search.aiEvaluationDefinition-meta.xml`. The spec pins `subjectVersion`, because an unpinned suite keeps running the version that was active when it was deployed. After each publish, bump `subjectVersion`, redeploy the suite, then rerun it from this directory:

```bash
sf agent test create --json --spec tests/Cumulus_Assistant-testing-center.yaml --api-name Cumulus_Assistant_Knowledge_Search --force-overwrite --target-org jdo-gj9q5q
sf agent test run --json --api-name Cumulus_Assistant_Knowledge_Search --wait 20 --result-format json --target-org jdo-gj9q5q
```

The mortgage, both apply, 6-month CD and auto loan cases leave the topic open (and the first apply case the actions), because either route is valid, so those six assertions always fail; judge those cases by `output_validation`. Testing Center counts a score of 3 or 4 out of 5 as a pass, so summarize runs with `python3 -I scripts/summarize_suite_results.py <run.json> ...`, which flags every score below 5. The suite has no case-creation test, because it runs live actions and could create a real Case. See `AGENTS.md` for the case list.

## Related

- `../DC_AgentForce_Markdown_Renderer/` — sibling project owning the `c__markdownResponse` Lightning type + `c/markdownRenderer` LWC.
- `AGENTS.md` — context for AI coding agents working on this project.
