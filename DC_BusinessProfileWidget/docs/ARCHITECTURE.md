# Architecture — Business Profile Widget

Plain-language view of how data reaches the card.

---

## Overview

1. User opens an **Account** record; the platform sets **`recordId`** on the LWC.  
2. **`businessProfileWidget`** calls **`BusinessProfileWidgetController.getProfileData`** with **`fieldMappingsJson`** (built from every **Field: …** `@api` property), assembly Flow name, optional Insight Flow names, **`geocodeBillingAddress`**, and **`pipelineOpportunityLimit`** (from the **Pipeline: max open opportunities** property: **0** or omitted → server uses up to **2000** open Opportunities). When **Agentforce summary** template Id is set and **auto-generate** is not false, it then calls **`getAgentforceOverviewSummary`** in a **second** Apex request (Einstein only — avoids mixing Connect with the heavy profile transaction).  
3. Apex **`buildFromSoql`** queries **Account** with columns inferred from non-`flow:` mappings.  
4. **`mergeFlowIntoProfile`** runs the assembly Flow when needed and copies **`flow:`** outputs into **`BusinessProfileResult`** (via `getVariableValue` with tolerant name matching).  
5. When configuration blocks Flow assembly (for example any `flow:` mapping but a blank assembly API name), the flow faults, or **interest expense** is `flow:`-mapped but Apex still has no numeric value after a successful interview, Apex sets **`assemblyFlowHint`** on the result; the LWC shows it as an orange note under **Liquidity waterfall**.  
5b. **`mergeAgentforceSummaryFromPromptTemplate`** (optional) calls **`ConnectApi.EinsteinLLM.generateMessagesForPromptTemplate`** when **Agentforce summary: prompt template ID** is set and **auto-generate** is not false; passes the **Account Id** to the configured prompt input (not a prediction JSON) and overwrites **`agentforceSummary`** on success (failures are logged only).  
6. **`mergeInsightFromFlow`** adds prediction and recommendations (reusing the assembly interview when API names match).  
7. **`enrichStructureTabData`** loads key contacts and related-account org chart data.  
8. **`enrichActiveFinancialAccountsAndPipeline`** (best effort) sets **`activeProducts`** from active **FinServ Financial Accounts** when available, **`activeProductsReflectsFinancialAccounts`**, and **`pipelineOpenOpportunities`** for open **Opportunities** on the Account (SOQL **`LIMIT`** from **`pipelineOpportunityLimit`**, max **2000**, ordered by amount descending then name).  
9. Optional **geocode** runs if coordinates are missing and geocoding is enabled.  
10. **`primaryRm`** may resolve from User Id to display name.  
11. The controller returns **JSON**; the LWC **`JSON.parse`**s it and renders.

---

## Security

- Controller is **`with sharing`**.  
- Users need read access to Account and related records used in SOQL and Flow.

---

## Sequence diagram

```mermaid
sequenceDiagram
    participant Page as Account record page
    participant LWC as businessProfileWidget
    participant Apex as BusinessProfileWidgetController
    participant DB as Salesforce DB
    participant Asm as Assembly Flow
    participant Pred as Insight Flow

    Page->>LWC: recordId set
    LWC->>Apex: getProfileData(fieldMappingsJson, flows, geocode, pipelineLimit)
    Apex->>DB: SOQL Account (mapped paths)
    DB-->>Apex: Account row
    opt assembly Flow needed
        Apex->>Asm: Flow.Interview.start
        Asm-->>Apex: output variables
        Apex->>Apex: mergeFlowIntoProfile
    end
    opt insightFlowApiName
        Apex->>Pred: same or new interview
        Pred-->>Apex: prediction, recommendations
    end
    Apex->>Apex: enrichStructureTabData, enrichActiveFinancialAccountsAndPipeline, geocode, resolvePrimaryRm
    Apex-->>LWC: JSON string
    opt second request: agentforce template + auto-generate
        LWC->>Apex: getAgentforceOverviewSummary(recordId, template, input key)
        Apex->>Apex: Einstein Connect (dual Input:Account.Id + Input:Account)
        Apex-->>LWC: summary JSON fragment
        LWC->>LWC: merge into profileData
    end
    LWC->>LWC: render tabs
```

---

[FLOW_GUIDE.md](FLOW_GUIDE.md) · [APEX_REFERENCE.md](APEX_REFERENCE.md)

## Structure queries

`enrichStructureTabData` reads CRM relationships independently of the Overview invocable. Queries run in user mode. [Structure data diagram](DIAGRAMS.md#structure-data)

| Source | Behavior and limits |
| --- | --- |
| `Account.ParentId` | Read the focal record and children with a 1,001-row limit. Include the readable parent. |
| `AccountAccountRelation` and `FinServ__AccountAccountRelation__c` | Read up to 1,000 active rows from each available junction, in either direction. Merge roles per related Account ID and exclude the focal record. The legacy `subsidiaries` count covers the resulting readable companies. |
| `AccountContactRelation` | Read up to 1,000 active links. Deduplicate by Contact ID. Check the Person Contact ID before linking a person to a Person Account. |
| `Contact.AccountId` | Up to 1,000 direct Contacts when the junction is absent or has no rows for the Account. Inactive-only links or unreadable junctions do not trigger fallback. |

Counts describe the records returned within these limits. Large structures can exceed them. The graph uses an independent reader, so use the [comparison checklist](HOW_TO.md#compare-structure-with-network) when diagnosing a difference.
