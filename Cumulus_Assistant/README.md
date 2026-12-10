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
| `genAiFunctions/DC_Product_Offers/` | GenAiFunction wrapping the `Product_Offers` retriever. Output `promptResponse` is typed `c__markdownResponse` so Agentforce auto-routes it through the markdown renderer. |
| `classes/DC_CustomerData*.cls` | Apex behind the `CustomerData360` subagent: `DC_CustomerDataDescribe` (find tables and columns), `DC_CustomerDataQuery` (run guarded SQL), `DC_CustomerDataSource` (allowlist and Data 360 SQL), `DC_CustomerDataTest`. `classes/DC_ClientFinancialSummary.cls` is the typed action behind the financial summary card, with `lightningTypes/dcClientFinancialCard` and `uiWidgets/dcClientFinancialCard` (HXL, needs API v67+). `classes/DC_ContactPoints.cls` is the same for the contact points card (`lightningTypes/dcContactPointsCard`, `uiWidgets/dcContactPointsCard`). `classes/DC_QueryTable.cls` builds the table card (column headers plus wrapping cells) that `QueryCustomerData` returns when the agent sets `showTable` (`lightningTypes/dcQueryTableCard`, `uiWidgets/dcQueryTableCard`). |
| `objects/DC_Agent_Data_Source__mdt/` + `customMetadata/` | Allowlist of the 140 customer-ready DMOs the subagent may query. Generated, do not hand-edit. |
| `scripts/generate_dc_agent_data_source.py` | Regenerates the allowlist records from the DataCloud_Inventory workbook. |

## Agent surface

The Cumulus Assistant is an **AgentforceEmployeeAgent** template targeted at Cumulus Bank employees: wealth advisors, retail bankers, commercial bankers, and treasury managers. It routes user input through 18+ topic subagents covering Case creation, communication, post-meeting follow-up, general CRM, proactive notifications, sales record creation, web search, client meetings, personalized recommendations, record management, product Q&A, FAQs, financial accounts, client insights, referrals, product offers, semantic data analysis, and customer data from Data 360.

Agent Script details live in `Cumulus_Assistant.agent` — too large to summarize here. Open the file and search for `start_agent agent_router:` for the routing logic.

The bundle matches the live `Cumulus_Assistant.v31` in the storm org (`jdo-gj9q5q`). The `agent_router` subagent runs on `sfdc_ai__DefaultSalesforceKoaExpress` (it previously used the Einstein HyperClassifier), and the rest of the agent runs on `sfdc_ai__DefaultGPT56Luna` through a top-level `model_config`. A `config.runtime` block turns on streaming, thought chunks, citations and groundedness, and leaves `reset_to_initial_node` and `user_skills` off.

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
  --test-level RunSpecifiedTests --tests DC_CustomerDataTest
```

The agent bundle is large (~3.7K lines) — deploys take longer than typical metadata. Allow a 10+ minute wait window. Assign the `DC_CustomerData360_User` permission set (Apex class access to `DC_CustomerDataDescribe` and `DC_CustomerDataQuery`) to each user who uses the agent. Data Cloud query access is a separate grant. Without both, the subagent's actions fail at runtime.

## Related

- `../DC_AgentForce_Markdown_Renderer/` — sibling project owning the `c__markdownResponse` Lightning type + `c/markdownRenderer` LWC.
- `AGENTS.md` — context for AI coding agents working on this project.
