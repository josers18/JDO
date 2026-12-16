# Deployment guide

## Prerequisites

- [Salesforce CLI v2](https://developer.salesforce.com/tools/salesforcecli) (`sf`)
- Authorized org: `sf org login web --alias <alias>`

## Standard deploy (per project)

From the project root (the directory that contains `sfdx-project.json`):

```bash
sf project deploy start --source-dir force-app --target-org <alias> --wait 10
```

Examples:

```bash
cd DC_Prediction_Model_LWC && sf project deploy start --source-dir force-app --target-org JDO
cd ../DC_Query_to_Table_LWC && sf project deploy start --source-dir force-app --target-org JDO
cd ../DC_PersonProfileWidget && sf project deploy start --source-dir force-app --target-org JDO
cd ../DC_BusinessProfileWidget && sf project deploy start --source-dir force-app --target-org JDO
```

## Default org (optional)

```bash
sf config set target-org JDO
```

Then omit `--target-org` if you prefer.

## Validate only

```bash
sf project deploy start --source-dir force-app --target-org <alias> --dry-run --wait 10
```

## Run Apex tests (when required by org policy)

```bash
sf project deploy start --source-dir force-app --target-org <alias> --test-level RunLocalTests --wait 30
```

Adjust `--test-level` per your pipeline.

## After deploy

1. **Lightning App Builder** — Add the component to an **app**, **home**, or **record** page; set properties.
2. **Activation** — Assign the page to apps and profiles (and record types for record pages).
3. **Permissions (standard users)** — Each JDO Lightning package ships a **permission set** that enables the Apex classes the UI calls. Assign the sets that match the components on your pages:

| Package | Permission set (API name) | Apex classes enabled |
|---------|---------------------------|----------------------|
| DC_Prediction_Model_LWC | **DC Prediction Model User** (`DC_Prediction_Model_User`) | `ClassificationModelLwcController` |
| DC_Multiclass_Prediction_LWC | **DC Multiclass Prediction User** (`DC_Multiclass_Prediction_User`) | `MulticlassPredictionLwcController`, `LlmOutputSanitizer` |
| DC_AgentForce_Output_LWC | **DC AgentForce Output User** (`DC_AgentForce_Output_User`) | `DcAgentforceOutputController`, `LlmOutputSanitizer` |
| DC_Query_to_Table_LWC | **DC Query to Table User** (`DC_Query_to_Table_User`) | `DcQueryToTableController` |
| DC_PersonProfileWidget | **Customer Profile Widget User** (`Customer_Profile_Widget_User`) | `CustomerProfileWidgetController` |
| DC_PersonProfileWidget | **Customer Profile Widget DataCloud Callout** (`Customer_Profile_Widget_DC_Callout`) | External Credential principal `D360-DataCloud_Integration` |
| React-Headless | `Account_Network_Access` for native graph Apex access | Follow the [network runbook](../React-Headless/docs/DEPLOYMENT_GUIDE.md#updating-the-relationship-network) for V2 and Lightning. Update [Business Profile Structure](../DC_BusinessProfileWidget/docs/DEPLOY.md#structure-only-update) independently. |
| DC_BusinessProfileWidget | **Standard profile patch** (see below) | `profiles/Standard.profile-meta.xml` enables all JDO LWC Apex classes on the **Standard** profile when deployed from this package |
| Web_Engagements_RT_Timeline | _(no permission set ships)_ | Grant **Apex class access** to `DataCloudWebEngagementController` and `CrmTimelineController` via permission sets or profiles. The Standard profile patch shipped by `DC_BusinessProfileWidget` does NOT include these new classes — extend it manually if you use that pattern. |

Assign **Customer_Profile_Widget_User** for the Person Profile Widget; optional **Customer_Profile_Widget_DC_Callout** only if you use the shipped Named Credential for other callouts. See [DC_PersonProfileWidget/docs/SETUP.md](../DC_PersonProfileWidget/docs/SETUP.md).

### Profile widgets — shared action allowlist and Platform Cache

**DC_PersonProfileWidget** and **DC_BusinessProfileWidget** both ship the custom metadata type **`Profile_Widget_Allowed_Action__mdt`**: the Flows and invocable Apex classes the widgets may run. The two copies are identical, so whichever package deploys last sets the type definition; keep them in sync. The seed records add up across both packages: Person ships 5, Business ships 3, and they overlap on 2. Any Flow or Apex class a page uses that isn't seeded needs its own record, or the widget shows *"… is not in the Profile Widget allowlist"*. Each package also ships a 1 MB org Platform Cache partition for geocode results (`CustomerProfileWidget`, `BusinessProfileWidget`). If the org has no free cache, set `allocatedCapacity` to `0` before deploying.

### Standard profile — JDO Apex (Business Profile package)

The **DC_BusinessProfileWidget** project includes **`profiles/Standard.profile-meta.xml`**, which grants **Apex class access** on the org’s **Standard** profile for every JDO Apex class versioned in Git: six widget controllers (**`BusinessProfileWidgetController`**, **`CustomerProfileWidgetController`**, **`ClassificationModelLwcController`**, **`MulticlassPredictionLwcController`**, **`DcAgentforceOutputController`**, **`DcQueryToTableController`**), **`LlmOutputSanitizer`**, and all **`*Test`** classes for those types. Deploy that file (or the whole `force-app` from **DC_BusinessProfileWidget**) so **Standard** users can run the LWCs without separate permission sets for those classes (and can run those tests from the UI when the profile allows). You still need object/field access, **Run Flow**, Data Cloud rights, etc., per component docs.

For orgs that use a different primary profile (e.g. **Minimum Access**), enable the same classes on that profile in Setup or clone the pattern into another profile metadata file.

**Setup → Permission Sets →** (open set) **→ Manage Assignments** for users or permission set groups. You still need **Run Flow**, **object/field** access, **Data Cloud** query rights, and **Einstein** features per component—see each project’s `docs/SETUP_GUIDE.md` or `docs/REQUIREMENTS.md`.

## Artifacts reference

Each project’s **`artifacts.md`** lists metadata in `force-app/main/default/` and dependencies.
