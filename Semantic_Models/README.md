# Semantic_Models

Python (stdlib) tooling that creates and verifies Salesforce Data Cloud semantic data models over REST in org `jdo-gj9q5q`. `sdm_lib.py` holds the REST client and payload builders; `sources.py` declares the sources; `patterns.py` and `build.py` turn them into payloads; tests live in `tests/`.

It delivers four new domain models, which put the 18 `BT_*` enrichment DMOs behind one account hub, and five `<Base>_Enriched` extensions, which add AI context (descriptions, visibility, business preferences) to the existing models without editing them. Design: `docs/superpowers/specs/2026-12-15-semantic-models-design.md`. In-repo and in-org consumers: [CONSUMERS.md](CONSUMERS.md).

## Commands

Run from `Semantic_Models/`. Access token comes from the `sf` CLI and is never printed.

| Command | What it does |
|---|---|
| `python sdm.py build` | Writes every payload to `payloads/` (git-ignored). No org call. |
| `python sdm.py apply <Model>` | Builds the payload, creates or replaces the model (`GET` 200 then `PUT`, 404 then `POST`, anything else raises before a write), then runs `verify`. Works for the four domain models and `<Base>_Enriched`. |
| `python sdm.py verify <Model>` | Compares the payload with the model in the org. |
| `python sdm.py delete <Model>` | Deletes a model. Delete an extension before its base. |
| `python sdm.py backup` | Saves `backups/<Base>.v67.0.json` for the five existing models. |
| `python sdm.py baseline` | Records `tests/baseline.json`, three answered questions per existing model, so an extension can be compared with its base. |

Offline tests: `python -m pytest tests -q`. Live tests (read-only, org required): `SDM_LIVE=1 python -m pytest tests -q`.

## The pattern

Every domain model hangs enrichment sources off one hub.

- **Hub filter.** The hub is `ssot__Account__dlm`, filtered to `Data_Source_Object = Account` (CRM accounts only, `filterLogic: "1"`). `Account_Count` is a model-level `COUNTD` calc.
- **Segment.** A calculated dimension `Account_Segment_clc` (Person, Household, Business, Unclassified, No CRM Account) lets one question cut any source by account type. All four domain models include the Household Membership and Household objects (household record type only), joined on `Household_Id`.
- **Latest snapshot.** Snapshot sources (monthly or weekly profiles) get an `Is Latest` flag per source plus `Latest_<Metric>_clc` calc measures that read only the newest snapshot. The raw measures are labeled "All Snapshots" and are for trends. Counts use `COUNTD` (distinct) and `SUM(IF flag ...)` (true counts).
- **Event streams.** Event sources (UserGems, Demandbase, the relationship graph, Gong, offers) get raw measures and a `COUNTD` event-count calc only. They have no latest flag.

## Verified overrides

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

Other facts: `directionality` accepts `Up` and `Down` (`Neutral` rejected). `SEMANTIC_VIEW` lists need comma separators (`DIMENSIONS a AS d0, b AS d1`), and a query with measures only is valid (a grand total).

## Coverage

| Model | Type | Sources (DMOs) |
|---|---|---|
| `Wealth_Household_Enrichment` | New, latest-snapshot | MoneyGuidePro, Plaid held-away, MSCI ESG, Claritas, CoreLogic (person only), Esri billing zip, Esri mailing zip (`BT_*` DMOs) |
| `Risk_Credit_Enrichment` | New, latest-snapshot | WorldCheck AML, D&B business credit, Moody's market context |
| `Business_Firmographics_Signals` | New, mixed | ZoomInfo, Harmonic, BoardEx (latest); UserGems, Demandbase, relationship graph out and in (events) |
| `Engagement_Offers_Enrichment` | New, events | Gong call sentiment, offer eligibility, offer eligibility history |
| `Financial_Accounts_Enriched` | Extension | 186 fields described, 79 hidden |
| `Transactions_Enriched` | Extension | 53 described, 29 hidden |
| `Trades_Enriched` | Extension | 61 described, 23 hidden |
| `Web_Engagements_Enriched` | Extension | 111 described, 53 hidden |
| `CSAT_NPS_Model_Enriched` | Extension | 8 described, 4 hidden |

The extensions copy each base's `businessPreferences` text and append their own lines, because an extension replaces that text. Keep the two in sync by hand. Sentiment is not set on the extensions (not honored). Base models are never written; `backups/` holds their v67.0 JSON and each base GET was compared with its backup by hand after the extensions were applied (recorded in the task reports; no automated test).

## Performance

Seconds for one semantic query per source, from the live runs in Tasks 4 to 7 (token cached, no CLI overhead). Every query was under 20 s.

| Model | Source / question | Seconds |
|---|---|---|
| Wealth | Account count by segment | 6.3 |
| Wealth | MSCI latest ESG by segment / rating distribution | 4.7 / 1.6 |
| Wealth | Plaid latest balance / distinct held-away accounts / active accounts | 2.8 / 1.3 / 3.9 |
| Wealth | MoneyGuidePro latest goal total | 2.9 |
| Wealth | Claritas latest wealth score | 2.4 |
| Wealth | CoreLogic latest value / owners | 1.2 / 2.9 |
| Wealth | Esri billing / mailing latest wealth index | 1.0 / 0.7 |
| Wealth | Household path sample / segment total = fact total | 0.5 / 5.6 |
| Risk | WorldCheck sanctions hits | 7.1 |
| Risk | Moody's latest market cap by segment | 6.8 |
| Risk | D&B Paydex by segment / rating distribution | 4.0 / 3.0 |
| Business | ZoomInfo LinkedIn followers | 6.5 |
| Business | BoardEx board size by segment / overall | 3.4 / 2.4 |
| Business | Harmonic traction | 2.5 |
| Business | Demandbase raw intent average | 2.8 |
| Business | UserGems events by type | 0.9 |
| Business | Graph edges out / in for top accounts | 1.3 / 1.3 |
| Engagement | Gong raw deal risk / call count by segment | 7.2 / 5.6 |
| Engagement | Offer probability by segment | 2.0 |
| Engagement | Offer history rows per month | 1.8 |

## Pitfalls

- `SentimentNone` is rejected; omit `sentiment` for neutral measures. `directionality` accepts `Up` and `Down` only.
- Join type must be `AUTO`; any other value is rejected on write (the API reads it back as `Auto`).
- Object `filters` need `filterLogic: "1"`.
- `synonyms` and `tags` are silently dropped by the API. Put synonyms and rules in `businessPreferences` as `#` lines.
- `query_semantic_data_model` cannot see calculated dimensions. Use `SEMANTIC_VIEW` through the SQL endpoint for those.
- Extension override markers: an override needs its name in `overriddenProperties` (`Description`, `Visibility`). Sentiment is accepted but ignored. System calcs such as `rowCount` cannot be overridden.
- Delete an extension before its base.
- Raw measures cannot be selected bare in `SEMANTIC_VIEW` (row-level). Wrap them: `AVG(Demandbase_Intent_Score)`, `SUM(...)`. Plain `Sum` measures on the existing base models behave the same way, so queries against them use calculated measures.
- `COUNT(DISTINCT ...)` is rejected on write and a `CountDistinct` measure on a Text field is rejected in `SEMANTIC_VIEW`. Use the `COUNTD` calc (see Distinct counts).
- Descriptions are capped at 255 characters, and each apostrophe counts +4 (stored as `&#39;`). `verify` compares HTML-unescaped text.
- `Account Name` is not unique and `Household_Name` is not unique (111 households share "Johnson Household"). Group by `Account_Id` or `Household_Id`.
- `list_models` pages through `items` and `nextPageUrl`.

## Known limits

- **Financial_Accounts_Enriched total balance (open, needs a user decision).** "What is the current total deposit balance?" is answered with `AVG(current_balance)` and no snapshot filter, labeled as a total. The extension text says total = SUM at the latest snapshot, but the agent keeps the field's default aggregation. Fix options: a latest-snapshot calc measure in the extension, or a default-aggregation change on the base. Neither is applied.
- **Engagement offers "right now" (Ruling 10).** The agent still wraps `AVG`, does not filter Recommended Action Rank = 1 and groups by Account Name. Values are now single-offer probabilities, not means over about 12 offers, but "best offer" is guidance only.
- **Wealth agent check 4 (MoneyGuidePro household ranking).** The agent ranks before dropping the NULL-household bucket and answers "no household stands out". The model is correct and the member-count test matches SQL; this is query shape.
- **CoreLogic by household (Ruling 9).** CoreLogic is person-only, but relationships are model-wide, so an agent can still group it by household and sum persons. Descriptions and business preferences tell it not to; this is guidance, not a gate.
- **Trades per-currency totals.** Totals mix USD, GBP and EUR unless the agent groups by Currency. The extension now warns and the agent check passes.
- **`sdm.py verify` does not compare calc expressions or aggregation types.** `tests/test_live.py::test_readback_matches_payload` compares them against a live GET.
- **Transactions base model.** Its only calculated measure `View_Test_lv_rowCount` counts a non-model object and fails with any dimension. This is a defect in the existing base model and was not changed; the baseline for Transactions uses a measure-only and two dimension-only entries.
- **Sentiment on existing models.** Not settable through an extension; the only route is a `PUT` to the base, which was not done.
