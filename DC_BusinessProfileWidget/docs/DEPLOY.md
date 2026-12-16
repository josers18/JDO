# Deploy — Business Profile Widget

Install the **Business Profile Widget** into a Salesforce org using **Salesforce CLI** (`sf`) or your normal pipeline (change set, CI) with the same metadata.

---

## Prerequisites

- [Salesforce CLI](https://developer.salesforce.com/tools/salesforcecli) installed.  
- Access to the target org.  
- Local path: **`DC_BusinessProfileWidget`**.

---

## Deploy

```bash
cd DC_BusinessProfileWidget
sf org login web --alias my-org --set-default   # if needed
sf project deploy start --source-dir force-app --target-org my-org --wait 10
```

Wait for **Succeeded**.

---

## What deploys

| Type | Name | Notes |
|------|------|--------|
| LWC | `businessProfileWidget` | Record, App, Home targets |
| Apex | `BusinessProfileWidgetController` | `with sharing` |
| Apex | `BusinessProfileWidgetControllerTest` | Tests |
| Remote sites | Nominatim, Photon | Geocoding (optional if geocode off) |
| Custom metadata type | `Profile_Widget_Allowed_Action__mdt` | Flow / Apex action allowlist (shared with `DC_PersonProfileWidget`) |
| Custom metadata records | 3 seed rows | `DC_CustomerProfile_Widget`, `DC_Multiclass_Business` (Flow); `DC_UnifiedAccounts` (Apex) |
| Platform Cache partition | `BusinessProfileWidget` | 1 MB org cache for geocode results; needs available org cache capacity |

**After deploy:** if your page uses a Flow or invocable Apex class not in the seed rows, add a **Profile Widget Allowed Action** record for it (Setup → Custom Metadata Types → Profile Widget Allowed Action → Manage Records). Otherwise the widget shows *"Flow \"X\" is not in the Profile Widget allowlist"*.

This package does **not** ship a permission set. Grant **Apex class access** to `BusinessProfileWidgetController` via profiles or permission sets. See [SETUP.md](SETUP.md).

---

## If deploy fails

- **Compile errors:** Confirm org API version supports the project (metadata **62.0**).  
- **Cache partition error:** the org has no free Platform Cache capacity. Lower `allocatedCapacity` to `0` in `cachePartitions/BusinessProfileWidget.cachePartition-meta.xml` — geocoding still works, just uncached.  
- **Test failures:** Run `sf apex run test --tests BusinessProfileWidgetControllerTest --synchronous`.

---

[SETUP.md](SETUP.md) · [README.md](../README.md)

## Structure-only update

For an existing installation, run from `DC_BusinessProfileWidget`. Replace `my-org` with the verified target. Keep `.forceignore` so `__tests__` stays local.

```bash
sf project deploy start --dry-run \
  --source-dir force-app/main/default/classes/BusinessProfileWidgetController.cls \
  --source-dir force-app/main/default/classes/BusinessProfileWidgetControllerTest.cls \
  --source-dir force-app/main/default/lwc/businessProfileWidget \
  --test-level RunSpecifiedTests --tests BusinessProfileWidgetControllerTest \
  --target-org my-org --wait 15 --json
```

Check for `Succeeded` and zero component errors. Remove `--dry-run` to publish the same scope. If Salesforce reports zero tests, run `sf apex run test --class-names BusinessProfileWidgetControllerTest --target-org my-org --wait 10 --json` separately. [Compare the direct CRM links](HOW_TO.md#compare-structure-with-network) after deployment.

## Local Structure tests

Use the installed Jest dependencies from the sibling React-Headless project. Run this in a Bash shell from the widget root. It creates a temporary test project and leaves the Salesforce source tree unchanged.

```bash
set -e
harness=$(mktemp -d "${TMPDIR:-/tmp}/profile-tests.XXXXXXXX")
mkdir -p "$harness/force-app/main/default/lwc"
cp sfdx-project.json "$harness/"
cp -R force-app/main/default/lwc/businessProfileWidget "$harness/force-app/main/default/lwc/"
ln -s "$PWD/../React-Headless/node_modules" "$harness/node_modules"
echo "module.exports = require('@salesforce/sfdx-lwc-jest/config').jestConfig" > "$harness/jest.config.js"
(cd "$harness" && node_modules/.bin/jest --runInBand)
```

Jest checks rendering and navigation. Verify layout in Lightning as well. The test DOM can warn about unsupported stylesheet syntax.
