# Artifacts — DC Business Profile Widget

Inventory of **`force-app/main/default/`**.

---

## Apex

| File | Role |
|------|------|
| `classes/BusinessProfileWidgetController.cls` | Account profile load: SOQL + optional assembly/insight Flows, structure enrich, **`enrichActiveFinancialAccountsAndPipeline`** (open Opps with configurable **`LIMIT`** up to 2000 + FinServ Financial Account count when available), geocode, JSON result. **`getAgentforceOverviewSummary`** — separate Aura method for Overview Einstein (**Connect** dual **`Input:Account.Id`** + **`Input:Account`**, anonymous-parity path, `without sharing` Connect bridge). **`getUnifiedRelationshipsQueryJson`** — optional Overview **Unified relationships** table via **`Invocable.Action`** on **`@InvocableMethod`** Apex (same pattern as Customer Profile Widget). |
| `classes/BusinessProfileWidgetControllerTest.cls` | 27 unit tests (`@TestVisible` seams, `HttpCalloutMock` geocode tests, allowlist and FLS-path tests). |

Account reads check field-level security on every path hop and run in **`USER_MODE`**; fields the user can't read are skipped. Every Flow / Apex action the page names must be in the allowlist below.

---

## Lightning Web Component

| Path | Role |
|------|------|
| `lwc/businessProfileWidget/` | **Business Profile Widget** bundle: **Pipeline** tab, icon field rows (Overview, Credit facilities, Structure), themes, Flow + field maps. |
| `lwc/businessProfileWidget/profileInsightRows.js` | Insight tab row helpers. |

---

## Custom metadata (action allowlist)

| Path | Role |
|------|------|
| `objects/Profile_Widget_Allowed_Action__mdt/` | Allowlist type (`Action_Type__c` = `Flow` / `Apex`, `Api_Name__c`). **Shared** with `DC_PersonProfileWidget`, which ships an identical copy. If the type has no rows, every action is allowed. |
| `customMetadata/Profile_Widget_Allowed_Action.*` | Seed rows: Flow `DC_CustomerProfile_Widget`, Flow `DC_Multiclass_Business`, Apex `DC_UnifiedAccounts`. |

---

## Platform Cache

| Path | Role |
|------|------|
| `cachePartitions/BusinessProfileWidget.cachePartition-meta.xml` | Org partition `local.BusinessProfileWidget` (1 MB) for geocode results — hits cached 48 h, misses 24 h. Zero capacity is safe: the widget falls back to live callouts (max 3 per load, 6 s timeout each). |

---

## Remote site settings

| Name | Purpose |
|------|---------|
| `Nominatim_OpenStreetMap` | Primary geocoder. |
| `Photon_Komoot_Geocoder` | Fallback geocoder. |

---

## Profiles

| File | Role |
|------|------|
| `profiles/Standard.profile-meta.xml` | Grants **Apex class access** on the **Standard** profile for **all** JDO Apex classes in this monorepo: six widget **`…Controller`** classes, **`LlmOutputSanitizer`**, and every matching **`*Test`** class (so **Standard** users can run those tests from the UI when needed). Deploy with this package. |

## Permission sets

No dedicated permission set for this widget; use the Standard profile patch above or grant **Apex class access** manually.

---

[docs/SETUP.md](docs/SETUP.md) · [docs/DEPLOY.md](docs/DEPLOY.md)

## Structure release

December 15, 2026. The controller supplies related companies, contacts and roles. The component renders them and opens the appropriate Salesforce record. [Data flow](docs/DIAGRAMS.md#structure-data) · [Scope and limits](docs/ARCHITECTURE.md#structure-queries) · [Network artifacts](../React-Headless/artifacts.md)

- [Controller tests](force-app/main/default/classes/BusinessProfileWidgetControllerTest.cls) passed all 27 methods in Salesforce. The [Structure Jest suite](force-app/main/default/lwc/businessProfileWidget/__tests__/structure.test.js) passed four cases covering display, record navigation, hidden contacts and empty results.
- [`.forceignore`](.forceignore) keeps the Jest files out of Salesforce metadata. Follow the [scoped deployment](docs/DEPLOY.md#structure-only-update) to update the widget without changing the Standard profile or unrelated metadata.
