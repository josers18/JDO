# Component reference — Business Profile Widget

**Bundle:** `businessProfileWidget`  
**App Builder label:** Business Profile Widget  

**Targets:** `lightning__RecordPage` (**Account** only), `lightning__AppPage`, `lightning__HomePage` (App/Home expose a **reduced** property set: mostly theme, typography, logo).

---

## Flows and geocoding (record page)

| Property (`@api`) | Type | Default | Description |
|-------------------|------|---------|-------------|
| `flowApiName` | String | `''` | **Profile assembly** autolaunched Flow API name. |
| `flowRecordIdVariable` | String | `recordId` | Assembly Flow input variable for **Account Id**. |
| `insightFlowApiName` | String | `''` | **Insight** prediction Flow (optional). |
| `insightFlowRecordIdVariable` | String | `recordId` | Insight Flow record Id input. |
| `flowPredictionVariable` | String | `prediction` | Flow output for prediction text. |
| `flowRecommendationsVariable` | String | `recommendations` | Flow output for recommendations (JSON/text). |
| `agentforceSummaryPromptTemplateId` | String | `''` | Optional **Einstein prompt template** for Overview **Agentforce summary** only (separate from Insight). When set and **Auto-generate** is true, the LWC calls **`getAgentforceOverviewSummary`** after **`getProfileData`** (separate Apex transaction). Apex invokes Connect with **`Input:Account.Id`** + **`Input:Account`**; it also tries a fixed **anonymous-parity** payload first so a mis-set input API name here does not break standard Account Record Snapshot templates. |
| `agentforceSummaryPromptInputApiName` | String | `Input:Account.Id` | Prompt Builder input for the **Account Id** string (default **`Input:Account.Id`**). You may use **`Input:Account`**; Apex still supplies both **`.Id`** and object slots. Template developer name / Id is sanitized (BOM and zero-width characters stripped). |
| `autoGenerateAgentforceSummary` | Boolean | `true` | When false, skips **`getAgentforceOverviewSummary`** on load even if **Agentforce summary: prompt template ID** is set. |
| `unifiedRelationshipsInvocableApexClass` | String | `''` | **Overview — Unified relationships (table):** Apex class API name for an **`@InvocableMethod`** (e.g. **`DC_UnifiedAccounts`**). **Class only**, not `Class.method`. **Blank** hides the **Overview** table. After **`getProfileData`** (+ optional Agentforce), the LWC calls **`getUnifiedRelationshipsQueryJson`** (**`Invocable.Action`**) with the page **`recordId`**. |
| `unifiedRelationshipsInvocableIdInput` | String | `id` | Invocable request variable that receives the **Account Id** string. |
| `unifiedRelationshipsInvocableJsonOutput` | String | `queryResultJSON` | Invocable output variable for JSON or plain text (non-strings serialized in Apex). |
| `geocodeBillingAddress` | Boolean | `true` | When true, Nominatim then Photon if map lat/lng missing (remote sites required). Cached; max 3 callouts per load. |

Every Flow and Unified-relationships Apex class named here must be in the **`Profile_Widget_Allowed_Action__mdt`** allowlist ([SETUP.md](SETUP.md#action-allowlist)).

---

## Field mappings (record page)

Each **`field*`** property is sent in **`fieldMappingsJson`** as a logical key (see `buildFieldMappings()` in `businessProfileWidget.js`).

**Value syntax:**

- **Account SOQL path:** API name or dotted relationship path validated against **Account** (e.g. `Name`, `BillingCity`, `Owner.Name`, `Custom__c`).  
- **`flow:VariableApiName`** — read from the assembly Flow after `start()`.  
- If the value is neither valid Account path nor `flow:`, Apex may treat it as a **legacy bare Flow variable** name.

**Overview / header**

| Property | Default (demo-oriented) |
|----------|-------------------------|
| `fieldCompanyName` | `Name` |
| `fieldLegalName` | `legalName` |
| `fieldCity` | `billingCity` |
| `fieldState` | `billingState` |
| `fieldStreet` | `billingStreet` |
| `fieldZip` | `billingPostalCode` |
| `fieldIndustry` | `industry` |
| `fieldEmployees` | `numberOfEmployees` |
| `fieldWebsite` | `website` |
| `fieldProfilePhotoUrl` | `''` (optional text/URL field or `flow:`) |
| `useWebsiteFavicon` | `false` |
| `fieldFounded` | `CreatedDate` (year from Created Date; blank → auto-discovery) |
| `fieldSicCode`, `fieldSicDescription`, `fieldTaxId` | demo API names |
| `fieldTierSegment`, `fieldRevenue`, `fieldRevenueGrowth` | demo API names |
| `fieldLoanBalance`, `fieldLoanLimit`, `fieldLoanUtilization`, `fieldDepositYtd`, `fieldInvestmentBalance`, `fieldInterestExpense` | Account path or **`flow:Var`** (same pattern); liquidity waterfall **Int. expense** reads `interestExpense` from the result. **`flow:` requires Profile assembly Flow API name** on the component; Flow variables must be **Available for output** (see [FLOW_GUIDE.md](FLOW_GUIDE.md) troubleshooting). An orange hint may appear under the waterfall when configuration blocks Apex from reading Flow outputs. Default for **Field: interest expense** is blank (falls back to demo `interestExpense` SOQL). **`[Deprecated] Interest expense (legacy)`** is still honored when the primary field is blank **or** still the demo token `interestExpense` while legacy holds **`flow:Var`**. |
| `fieldAgentforceSummary` | `''` — Overview **Agentforce summary** (above **Company**): Account long text or **`flow:Var`** from **assembly** Flow when **Agentforce summary: prompt template ID** is blank. When the prompt template is set and generation succeeds, that text **replaces** this mapping. Blank **field** still shows the section when the prompt template is configured. |
| `fieldCustomerSince`, `fieldPrimaryRm`, `fieldActiveProducts` | demo API names; **`activeProducts`** may be **overwritten** by a live **Financial Account** count when FinServ is present (see **Live CRM enrichments**) |
| `fieldSubsidiaries` | Legacy binding. Overview and Structure count distinct readable related Accounts. |
| `fieldLastInteraction` | `lastInteractionDate` |
| `fieldWalletCapture` | `''` (blank → Apex tries common “last used channel” fields + label match) |

**Credit / bureau style fields**

`fieldCreditRating`, `fieldCreditRatingAgency`, `fieldCreditOutlook`, `fieldCreditScore`, `fieldMoodysRating`, D&B, Experian, Equifax, S&P, Moody’s agency, Fitch, etc. Defaults point at common `__c` demo names—change to your org’s API names or `flow:` outputs.

**Health / relationship signals (mapped fields; UI)**

These slots still populate **`BusinessProfileResult`** from SOQL or **`flow:`** for integrations, formulas, or future UI. The **Pipeline** tab does **not** render the old health-score bars; it shows **open Opportunities** from Apex (see **Live CRM enrichments** below).

`fieldRelationshipScore`, `fieldPropensityToExpand`, `fieldAttritionRisk`, `fieldWalletShare`, `fieldNps`.

**Compliance / digital**

`fieldKycStatus`, `fieldAmlStatus`, `fieldTwoFaStatus`, `fieldPaperlessEnrolled`, `fieldWireEnabled`.

**Branch / map**

| Property | Default |
|----------|---------|
| `fieldAssignedBranch` | `assignedBranch` |
| `fieldBranchDistance` | `assignedBranchDistance` |
| `fieldBranchAddress` | `assignedBranchAddress` |
| `fieldBranchHours` | `assignedBranchHours` |
| `fieldBranchStatus` | `assignedBranchOpenStatus` |
| `fieldMapLatitude` | `BillingLatitude` |
| `fieldMapLongitude` | `BillingLongitude` |

---

## Live CRM enrichments (record page; no extra App Builder wiring)

Apex **`enrichActiveFinancialAccountsAndPipeline`** runs after structure enrichment (best effort; failures are logged, not thrown to the user):

| JSON field | Meaning |
|------------|---------|
| **`pipelineOpenOpportunities`** | List of open **Opportunity** rows on the Account: `id`, `name`, `stageName`, `amount` (see **Pipeline: max open opportunities** below; default server cap **2000**, ordered by amount desc then name). Drives the **Pipeline** tab list. |
| **`activeProducts`** | When **`FinServ__FinancialAccount__c`** is queryable and an Account lookup is resolved, set to **COUNT** of active financial accounts (`FinServ__IsActive__c = true`, or `FinServ__Status__c = 'Open'` when IsActive is unavailable). Otherwise unchanged from field mapping. |
| **`activeProductsReflectsFinancialAccounts`** | `true` only when **`activeProducts`** was set from the live Financial Account count (so the LWC can show **“N active financial account(s)”** instead of **“N facilities”**). |

---

## Tabs and visibility (record page)

| Property | Default | Description |
|----------|---------|-------------|
| `cardTitle` | Business profile | |
| `overviewTabLabel` … `insightTabLabel` | Overview, **Pipeline**, Credit, Structure, Location, Insight | **`healthTabLabel`** defaults to **Pipeline** (tab id in code remains `health` for backward compatibility). |
| `showOverviewTab`, `showHealthTab`, `showCreditTab`, `showStructureTab`, `showLocationTab`, `showInsightTab` | `true` | **`showHealthTab`** controls visibility of the **Pipeline** tab. |
| `pipelineOpportunityLimit` | `0` | **`0`** (default) → load up to **2000** open opportunities (practical “all” on the Account). **1–2000** → SOQL `LIMIT` for the Pipeline list. Hard cap **2000** for payload and governor safety. |
| `showKpiStrip`, `showComplianceFlags`, `showAgentforceSummary`, `showRiskMatrix`, `showWaterfallChart` | `true` | **`showAgentforceSummary`** when **Field: Agentforce summary** is non-blank **or** **Agentforce summary: prompt template ID** is set. |
| `showUnifiedRelationships` | `true` | When **false**, hides the **Overview** invocable **Unified relationships** **table** even if **Unified relationships: Apex class API name** is set. Does **not** affect the **Structure** tab block also titled **Unified relationships** (static field rows). |
| `agentforceSummarySectionLabel` | Agentforce summary | Overview section title above **Company**. |
| `unifiedRelationshipsSectionLabel` | Unified relationships | Section title for the **Overview** **scrollable table** (below **Relationship**). |
| `showOrgChart`, `showKeyContacts` | `true` | Structure lists companies and people separately. If Key contacts is hidden, the organization chart includes a featured person when available. |
| `showBranchProximity` | `true` | Location |
| `showAiActions` | `true` | Insight recommendation bars |

---

## UI layout notes (record page)

| Area | Behavior |
|------|----------|
| **Overview — Agentforce summary** | Optional inset card **above Company**: narrative text from **`agentforceSummary`** (SOQL, assembly **`flow:`**, or Einstein via **`getAgentforceOverviewSummary`**). Uses class **`wp-ai-summary`**; optional **`aiSummaryTextColor`** overrides the default secondary text color for generated body text (not empty-state hints). |
| **Overview — Company / Relationship** | **Field rows** with **`lightning-icon`** + label (utility / standard icons), matching Customer Profile styling (`wp-field-rows`, `wp-field-key--iconrow`). |
| **Overview — Unified relationships (table)** | Optional **below Relationship** when **Unified relationships: Apex class API name** is set: JSON (or plain text) from **`getUnifiedRelationshipsQueryJson`** / **`Invocable.Action`**, same parsing rules as Customer Profile (`wp-unified-rel-*` classes). Distinct from **Structure → Unified relationships** (CRM field rows). |
| **Pipeline** | Three columns per row: **stage** (left) · **opportunity name** (center, link to record) · **amount** (right). The Pipeline inset card is **scrollable** (`max-height` + overflow) when there are many rows. |
| **Credit — Facilities** | Same **icon + field row** pattern inside an inset card (not a plain two-column table). |
| **Structure — Unified relationships** | Shows account roles, linked contacts, the distinct related Account count and referral information. Unavailable values display a dash. |

---

## Theme (record page; subset on App/Home)

**Visual reference:** [Widget theme catalog (PDF)](assets/widget_theme_catalog.pdf).
**Implementation reference (NEW LWCs start here):** [docs/THEME_CATALOG.md](../../docs/THEME_CATALOG.md) — the cookbook covers the `--wp-*` CSS variable contract, the `_isConnected`/RAF/`_lastAppliedThemeKey` lifecycle canon, the adapter pattern (`cockpitThemes.js`-style) for adding component-specific tokens, the App Builder switcher UI + `meta.xml` `datasource`, and a copy-paste starter skeleton.

| Property | Notes |
|----------|--------|
| `themeMode` | 42 presets (see meta `datasource`). |
| `showThemeSwitcher` | Demo-only four-button switcher. |
| `accentColor`, `warningColor`, `negativeColor`, `positiveColor` | Hex overrides. **`accentColor`:** any value you set (including the default gold) is used for tabs, links, tier chip, KPI “up” deltas, etc. **Clear** the property in App Builder to derive accent from the theme’s tab chrome (e.g. banking blues). |
| `backgroundLightenPercent` | 0–50 mixes white into solid backgrounds. |
| `textColorPrimaryOverride`, `Secondary`, `Tertiary` | Optional hex/rgba. |
| `aiSummaryTextColor` | Optional hex/rgba. Font color for **generated** AI narrative: Overview Agentforce summary body and Insight tab AI summary. Empty = theme **secondary** text. Does not recolor error lines (`.wp-ai-summary--err`) or the Agentforce empty/hint styling. **Record, App, and Home** targets. |
| `textScalePercent` | 85–160. |
| `textEmphasis` | `default`, `medium`, `strong`. |

---

## Insight / Einstein (record page)

| Property | Notes |
|----------|--------|
| `promptTemplateId` | Einstein prompt template Id or API name. |
| `promptInputApiName` | Default `Input:Prediction_Context`. |
| `autoGenerateSummary` | Default `true`. |
| `insightRecommendationsPositiveMeansGood` | Bar coloring. |
| `insightRecommendationsRiskColor`, `GoodColor` | Hex. |
| `insightRecommendationsSectionTitle` | Default `Recommended actions`. |

---

## Deprecated / reserved

| Property | Notes |
|----------|--------|
| `profilePhotoUrl`, `profilePhotoFlowOutputVariable`, `assemblyOutProfilePhotoUrl` | Prefer **`fieldProfilePhotoUrl`** with SOQL or `flow:`. |
| `recordIdFieldName` | Reserved for Flow output binding. |

---

## Platform

| Attribute | Source |
|-----------|--------|
| `recordId` | Set automatically on **Account** record pages. |

---

[HOW_TO.md](HOW_TO.md) · [FLOW_GUIDE.md](FLOW_GUIDE.md) · [APEX_REFERENCE.md](APEX_REFERENCE.md)
