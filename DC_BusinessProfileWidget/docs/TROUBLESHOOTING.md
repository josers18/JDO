# Troubleshooting — Business Profile Widget

---

## Deploy and Apex

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| Component error “Apex not allowed” or similar | **BusinessProfileWidgetController** not enabled for user | Grant Apex class access on profile or permission set ([SETUP.md](SETUP.md)). |
| LWC1702 mentions `createElement` | Salesforce picked up a Jest file. | Deploy from the widget project root with `**/__tests__/**` in `.forceignore`. Repeat the [scoped validation](DEPLOY.md#structure-only-update). |
| Deploy compile error | API version / org mismatch | Project uses **62.0**; resolve with developer. |
| Error **Flow "X" is not in the Profile Widget allowlist** (or **Apex "X"**) | The Flow / invocable class isn't in `Profile_Widget_Allowed_Action__mdt` | Add a record with **Action Type** `Flow`/`Apex` and **Api Name** `X` ([SETUP.md](SETUP.md#action-allowlist)). |
| **You do not have access to this Account.** | A mapped field or the base query isn't readable in `USER_MODE` | Check the user's object/field permissions on Account. |
| **Account not found or not shared with you.** | Sharing hides the record from the user | Confirm the user can open the Account itself. |
| Deploy fails on the **cache partition** | No free Platform Cache capacity | Set `allocatedCapacity` to `0` in the partition XML; geocoding works uncached. |

---

## Field mappings

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| Slot always empty | Invalid Account path, or the user can't read that field | Use **Setup → Object Manager → Account → Fields** API names; test dotted paths like `Owner.Name`. Fields hidden by field-level security are **skipped** (shown blank) rather than erroring — check FLS on every hop of the path. |
| Flow value ignored | Missing `flow:` prefix or wrong variable API name | Use **`flow:OutputVar`**; match Flow **variable** API name. Apex also tries space→underscore and common case variants (same resolution as Insight Flow outputs). |
| Assembly Flow never runs | All mappings are valid SOQL only | Expected: Flow is optional when every field resolves from Account. |
| Waterfall **Int. expense** (or other slot) shows **$0** with `flow:…` while Account/Flow debugger looks fine | **Assembly flow never ran**, **variable not readable from Apex**, or **value only exists in a subflow** | **(1)** Set **Profile assembly Flow API name** to the **same** autolaunched flow you debug (namespace prefix if managed). If this is blank, other waterfall rows can still fill from SOQL while `flow:` slots stay empty. **(2)** In Flow Builder → **Manager** → **Variables** → mark the variable **Available for output**; otherwise `getVariableValue` in Apex often returns null. **(3)** If the number is assigned inside a **subflow**, copy it to a variable on the **parent** assembly flow and map `flow:` to that parent name. **(4)** Refresh the page and read the **orange hint** under **Liquidity waterfall** (when present); it summarizes the most likely fix. See [FLOW_GUIDE.md](FLOW_GUIDE.md) → *Troubleshooting: liquidity waterfall Int. expense stays $0*. |

---

## Insight and AI

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| No prediction | Insight Flow blank or failed silently | Set **Autolaunched flow API name (predictions)**; check debug logs. |
| Summary error | Template Id or input name wrong | Match **Prompt template text input API name**; confirm Einstein enabled. |
| Overview **Agentforce summary** empty; hint mentions **Zero generations** or shows a **Connect payload** snippet | Template inactive, no model, permissions, wrong **template Id** vs org, or **record is not Account** | Confirm template is **active**, a model is assigned, and the page user has Einstein / prompt access. Run **`scripts/anon_test_prompt.apex`** in the **same org** with the same template name and an Account Id. Ensure the widget is on an **Account** record page (prefix **001**). Read the **Detail** line: serialized Connect output often explains the failure. |
| Anonymous Apex works but the widget used to fail with the same user | Einstein mixed into the large **`getProfileData`** transaction | Current builds call **`getAgentforceOverviewSummary`** separately; redeploy **`businessProfileWidget`** + **`BusinessProfileWidgetController`** and hard-refresh the page. |

---

## Theme and accent color

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| Accent stays blue while **Accent color (hex)** is gold | Older builds treated the default gold the same as “use theme tab color” (blue on banking themes). | Redeploy the latest `businessProfileWidget` bundle; confirm **Accent color** is **`#b8956a`** (or your hex). To get **theme-derived** blue, **clear** the Accent color field in App Builder. |

---

## Map and geocoding

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| No pin | No coordinates and geocode off | Set **Field: map latitude/longitude** or enable geocoding + remote sites. |
| Callout errors | Remote sites missing or blocked | Deploy **Nominatim** / **Photon** remote sites or disable geocoding. |
| Pin missing for an address that was just fixed | Previous miss is cached for 24 h | Wait, or clear the `BusinessProfileWidget` partition in **Setup → Platform Cache**. |

---

## Structure tab

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| Structure and Network counts differ | Structure uses direct CRM records. Network can also show simulated relationships and expanded paths. | Compare unique company IDs and people separately. A December 2026 check on a business Account found four companies and seven people in Structure, plus two simulated advisors in Network. |
| Missing company or contact | Inactive relationship, record access, or a source limit | Verify the relationship is active and readable. The widget requests up to 1,000 junctions per source, 1,001 hierarchy rows and 1,000 contacts. |
| Empty org chart | Sharing or no related accounts | Confirm user can read **AccountContactRelation** / junction objects. |

---

## Pipeline tab

| Symptom | Likely cause | Try |
|---------|--------------|-----|
| Fewer rows than expected | **Pipeline: max open opportunities** set to a small number | Set **0** for the server maximum (**2000**) or raise the cap. |
| Pipeline empty | No open **Opportunity** on Account, or no **read** on Opportunity | Confirm related opps are **Open** and the user has **Read** on **Opportunity** and needed fields (`StageName`, `Amount`, etc.). |
| List feels heavy | Many hundreds of opps | Lower **Pipeline: max open opportunities** to a smaller **1–2000** value. |

---

[SETUP.md](SETUP.md) · [FLOW_GUIDE.md](FLOW_GUIDE.md)
