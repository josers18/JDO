# Semantic_Models

Python (stdlib) tooling that creates and verifies Salesforce Data Cloud semantic data models over REST in org `jdo-gj9q5q`. `sdm_lib.py` holds the REST client and payload builders; tests live in `tests/`.

Run offline tests: `cd Semantic_Models && python -m pytest tests -q`

Verified overrides: Description, Visibility

Probe `probe_overrides.py` (2026-12-15, `ZZ_Probe_Base` and `ZZ_Probe_Ext`, deleted afterwards), merged GET of the extension:

- Description: overridable (verified earlier).
- Visibility: overridable (base `isVisible: true`, extension `false` with `overriddenProperties: ["Visibility"]`; merged GET returned `false`).
- Sentiment: not honored (base `SentimentTypeUpIsGood`, extension `SentimentTypeUpIsBad` with `overriddenProperties: ["Sentiment"]`; merged GET still returned `SentimentTypeUpIsGood`; the write was accepted).
- BusinessPreferences: replaced, not merged (base `# base rule`, extension `# ext rule`; merged GET returned only `# ext rule`). An extension must carry the base text plus its additions, or fall back to PUT.

## Distinct counts

Checked live against a temporary `ZZ_Lib_Probe` model (hub `ssot__Account__dlm`), v67.0.

| Form | Write | Query via `SEMANTIC_VIEW` |
|---|---|---|
| Measure `aggregationType: "CountDistinct"` on a Text DMO field (`dataType: "Number"`) | accepted | rejected: "MEASUREMENTS can only reference fields with ... aggregated ... Field has evaluation level(s): row-level" |
| Calculated measure `COUNT([Obj].[Field])` | accepted | works, but counts non-null rows (not distinct) |
| Calculated measure `COUNTD([Obj].[Field])` | accepted | works and is distinct (5 vs `COUNT` 15, matching SQL `COUNT(DISTINCT)`) |
| Calculated measure `COUNT(DISTINCT [Obj].[Field])` | rejected (formula validation) | n/a |

Working shape: `calc_meas(api, label, "COUNTD([Obj].[Field])", description)`, exposed as `distinct_count_meas(api, label, obj_api, field_api, description)`. `Field` is the semantic field apiName (dimension/measure on `Obj`), not the DMO column. Note `COUNT([Obj].[DMO_COLUMN])` with the raw DMO column name is rejected; use the semantic apiName.

Other facts: `directionality` accepts `Up` and `Down` (`Neutral` rejected). `SEMANTIC_VIEW` lists need comma separators (`DIMENSIONS a AS d0, b AS d1`), and at least one dimension is required.
