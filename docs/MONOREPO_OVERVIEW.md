# Monorepo overview

## What lives here

Each top-level folder that contains `sfdx-project.json` is a **complete DX project**. There is no shared `force-app` at the repository root; deploy **from the project directory** you care about. Content-generation folders, such as `Customer_Documents`, are local generator assets rather than DX deployments.

```mermaid
flowchart TB
    subgraph repo [JDO repository]
        P[DC_Prediction_Model_LWC]
        M[DC_Multiclass_Prediction_LWC]
        A[DC_AgentForce_Output_LWC]
        MR[DC_AgentForce_Markdown_Renderer]
        CA[Cumulus_Assistant]
        Q[DC_Query_to_Table_LWC]
        C[DC_PersonProfileWidget]
        B[DC_BusinessProfileWidget]
        RH["React-Headless"]
        W[Web_Engagements_RT_Timeline]
        H[Customer_Hydration]
        D[Customer_Documents]
        SC[Snowflake_Cumulus_Common]
        SD[Snowflake_*_* x13<br/>Cumulus datasets]
    end
    P --> |Flow + optional Prompt| SF[(Salesforce org)]
    M --> |Flow + optional Prompt| SF
    A --> |Autolaunched Flow| SF
    MR --> |Lightning Type c__markdownResponse + renderer override| SF
    CA --> |GenAiFunction promptResponse typed c__markdownResponse| MR
    Q --> |ConnectApi.CdpQuery| SF
    C --> |SOQL + Flow + optional Einstein Overview + Insight| SF
    RH -->|Atlas V2 and Account Network LWC| SF
    B --> |Account field map + Flow + optional Overview Agentforce + Insight| SF
    W --> |Data Graph callout + parallel CRM SOQL| SF
    H --> |Bulk API 2.0 + Apex post-load + Data Cloud REST| SF
    D --> |ReportLab PDF generation| PDF[(Generated customer documents)]
    SC --> |V_ACCOUNT_ANCHORS feeds 13 SPs| SD
    SD --> |Snowpark MERGE| SNOW[(DATA_JEDAIS.FINS__PUBLIC<br/>3.97M rows · 13 tables)]
    SNOW --> |Direct_Access federate / zero-copy| DC[(Salesforce Data Cloud<br/>13 DLO/DMO pairs)]
    DC --> SF
```


- [Network data flow and influence](../React-Headless/docs/NETWORK_DIAGRAMS.md) covers both React and Lightning.
- [Business Profile Structure](../DC_BusinessProfileWidget/docs/DIAGRAMS.md#structure-data) covers direct CRM links on the same Account.

## Naming vs App Builder labels

| Folder / bundle API name | App Builder (master label) |
|---------------------------|----------------------------|
| `classificationModelLwc` | Prediction Model |
| `multiclassPredictionLwc` | Multiclass Prediction |
| `dcAgentforceOutputLwc` | DC AgentForce Output |
| `markdownRenderer` | Markdown Renderer (Lightning Type `c__markdownResponse` renderer override; markdown only) |
| `aiAuthoringBundles/Cumulus_Assistant` | Cumulus Assistant (Agentforce agent bundle, employee assistant template) |
| `dcQueryToTableLwc` | DC Query to Table |
| `customerProfileWidget` | Customer Profile Widget |
| `accountRelationshipNetwork` | [Account Relationship Network](../React-Headless/docs/ACCOUNT_RELATIONSHIP_NETWORK.md) |
| `businessProfileWidget` | Business Profile Widget |
| `webEngagementData` | Real Time Digital Engagements |
| `customer_hydration` (Python) | Customer Hydration CLI |
| `customer_documents` (Python) | Customer document generator |
| `Snowflake_Cumulus_Common` (Python + SQL) | Cumulus pipelines foundation (V_ACCOUNT_ANCHORS, helpers) |
| `Snowflake_*_*` × 13 (Python + SQL) | Cumulus dataset SPs — see [ROLLOUT.md](../Snowflake_Cumulus_Common/docs/ROLLOUT.md) |

Historical Apex class names (e.g. `ClassificationModelLwcController`) are kept for stable upgrades in orgs that already deployed earlier versions.

## Clone and work on one project

```bash
git clone https://github.com/josers18/JDO.git
cd JDO/DC_Query_to_Table_LWC
sf org login web --alias my-org --set-default
sf project deploy start --source-dir force-app --target-org my-org
```

Repeat with a different subdirectory for other packages.

## Coexistence in one org

- **Prediction Model** and **Multiclass Prediction** use **different** Apex classes and LWC bundle names; both can deploy to the same org.
- **AgentForce Output** and **Query to Table** are independent packages as well.
- Watch for overlapping **permission sets** or **flow API names** only if you name new org metadata identically to samples shipped in-repo.
