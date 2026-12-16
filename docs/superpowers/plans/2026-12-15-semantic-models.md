# Semantic Models for the Enrichment Datasets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build four domain semantic data models over the `BT_*` enrichment DMOs, and add AI context to the five existing overlapping models through extension models, all verified against SQL ground truth in org `jdo-gj9q5q`.

**Architecture:** A new `Semantic_Models/` component. Python definitions (one metadata JSON per DMO plus one source table) generate committed payload JSON; a small CLI applies each payload through the SDM REST API with read-back verification. Offline pytest checks payload invariants; live pytest compares `SEMANTIC_VIEW` SQL with plain SQL on the DMOs. Existing models are never rewritten: `<Base>_Enriched` extension models override descriptions.

**Tech Stack:** Python 3.14 (standard library plus `pytest`), Salesforce CLI (`sf`) for the token only, SDM REST `/services/data/v67.0/ssot/semantic/models`, SQL `/services/data/v66.0/ssot/query-sql`, Tableau Next MCP (`analyze_data`) for the agent check.

**Spec:** `docs/superpowers/specs/2026-12-15-semantic-models-design.md` (approved, rev 3). Read it first; this plan only records decisions the spec leaves open.

## Global Constraints

- Org alias `jdo-gj9q5q`, API v67.0 for SDM, v66.0 for `query-sql`. Create is POST; PUT replaces; DELETE needs a bodiless HTTP DELETE (use `urllib`, not `sf api request`).
- Token: `sf org auth show-access-token --no-prompt -o jdo-gj9q5q` prints a boxed table; extract with regex `00D[A-Za-z0-9!._-]{20,}` (never strip whitespace). Instance URL: `sf org display -o jdo-gj9q5q --json` → `result.instanceUrl`.
- Aggregation enum: `Sum, Average, CountDistinct, UserAgg, Min, None` (`Average`, not `Avg`). Calculated measures use `UserAgg` for both `aggregationType` and `totalAggregationType`, level `AggregateFunction`.
- `sentiment: "SentimentNone"` is rejected: omit the key for neutral measures. Valid: `SentimentTypeUpIsGood`, `SentimentTypeUpIsBad`.
- Model-level relationships use `joinType: "AUTO"` only. Object-level `filters` need a `filterLogic` string (`"1"`).
- No `synonyms` or `tags` fields (silently dropped). Synonyms and rules live in `businessPreferences` as `#`-prefixed lines, merged into, never replacing, existing guidance.
- Every model: `dataspace: default`, `agentEnabled: true` for the four new models, `queryUnrelatedDataObjects: "Union"`, hub `ssot__Account__dlm` filtered to `Data_Source_Object = 'Account'`.
- Account Segment record types: Household `012am000001mrZpAAI`; Person `…mrZnAAI`, `…mrZmAAI`, `…mrZlAAI`; Business `…mrZqAAI`, `…mrZoAAI`, `…mrZkAAI`, `…mrZNAAY` (all prefixed `012am000001`); else `Unclassified` if `Data_Source_Object = 'Account'`, else `No CRM Account`.
- Excluded DMOs: `BT_Business_Product_Recommendations`, `BT_Personal_Product_Reco_Training`.
- Probe/temp models are named `ZZ_*` and deleted at the end of the task that creates them (extension before base). `GET /ssot/semantic/models` must show no `ZZ_` model at the end of every task.
- Do not touch or revert unrelated working-tree changes. Work on branch `feat/semantic-models` in a git worktree; code goes through a PR (not straight to main). Commit trailer: `Co-Authored-By: Claude Code <noreply@anthropic.com>`.
- Existing `Web_Engagements_Extended_9fe` and `CSAT_NPS_Model_Extended_9fe` are left alone; `<Base>_Enriched` extends the base directly.

## Review Focus

1. Fact rows whose id matches no CRM account must land in `No CRM Account`, never `Unclassified`; segment totals must equal the fact total (Task 4, Task 5).
2. Asking a person-only source (CoreLogic) or Business-only source for the wrong segment returns NULL/no rows and `businessPreferences` says so (Task 4).
3. Plaid has several rows per account-month: latest-snapshot sums must equal SQL and "how many held-away accounts" must use a distinct count (Task 4).
4. Applying a payload twice must leave the model identical (idempotent POST-then-PUT), and a failed apply must not leave a half-built `ZZ_` or target model (Task 1, Task 2).
5. Existing consumers: a base model's GET is byte-identical before and after its extension is created, and existing `businessPreferences` (Transactions 5,033 chars, Trades 203) survive in the extension (Task 9).

---

## File Structure

```
Semantic_Models/
├── AGENTS.md, README.md
├── sdm_lib.py            REST client, payload builders, SEMANTIC_VIEW SQL builder, BP merge
├── patterns.py           hub objects, Account Segment, latest-snapshot generator, coverage BP lines
├── sources.py            SOURCES table (one entry per enrichment object) and MODELS (model → source names)
├── build.py              writes payloads/<model>.json from sources.py + fields/*.json (+ existing/*.json)
├── sdm.py                CLI: build | apply <model> | verify <model> | delete <model> | backup
├── fields/<DMO>.json     per-field metadata: label, description, visible, agg, direction, sentiment
├── dmo_snapshots/<DMO>.json   committed DMO describe output (field names and types)
├── existing/<Base>.json  override spec for each existing model (descriptions, visibility, sentiment, BP lines)
├── payloads/             generated, committed
├── backups/              GET of each existing model, committed
└── tests/                test_lib.py, test_patterns.py, test_payloads.py, test_live.py, questions.json, baseline.json
```

## Source table (drives `sources.py`)

`Key` is the account key field; `Date` is the snapshot field (blank = event stream, raw measures only). Metrics are the minimum "Latest" measures; add more when a field is clearly a headline metric. Every other Number field is exposed as a raw measure labelled `<Metric> (All Snapshots)`.

| Model | Object | DMO | Key | Date | Latest metrics | Applies to |
|---|---|---|---|---|---|---|
| Wealth_Household_Enrichment | `MoneyGuidePro` | `BT_MoneyGuidePro_Financial_Plans__dlm` | `account_id__c` | `profile_month__c` | `total_goal_amount_usd__c`, `monthly_income_target_usd__c`, `monte_carlo_success_pct__c` (Average) | All |
| | `PlaidHeldAway` | `BT_Plaid_Held_Away__dlm` | `account_id__c` | `profile_month__c` | `balance_usd__c`, `monthly_net_flow_usd__c`, distinct `held_away_account_id__c` | Business, Person |
| | `MSCI` | `BT_MSCI_ESG_Scores__dlm` | `account_id__c` | `profile_month__c` | overall ESG score, `environmental_score__c` (UpIsGood), `controversy_flag_count__c` (UpIsBad) | All |
| | `Claritas` | `BT_Claritas_Demographics__dlm` | `account_id__c` | `profile_month__c` | `wealth_`, `investment_`, `mortgage_propensity_score__c` | Person, Business, Household |
| | `CoreLogic` | `BT_Corelogic_Property__dlm` | `account_id__c` | `profile_quarter__c` | `estimated_property_value__c`, `equity_usd__c`, `heloc_opportunity_score__c` | Person only |
| | `EsriBilling`, `EsriMailing` | `BT_ESRI_GEO_Footprint__dlm` (same DMO twice) | `branch_zip__c` | `profile_month__c` | `wealth_index__c`, `median_household_income__c`, `market_penetration_pct__c` | All (zip match) |
| Risk_Credit_Enrichment | `WorldCheck` | `BT_WorldCheck_AML__dlm` | `account_id__c` | `profile_date__c` | sanctions hits (count of `sanctions_hit__c = true`) | All |
| | `DNB` | `BT_DNB_Business_Credit__dlm` | `account_id__c` | `profile_month__c` | `paydex_score__c`, `composite_risk_score__c` (UpIsBad) | All |
| | `Moodys` | `BT_Moodys_Market_Context__dlm` | `account_id__c` | `profile_date__c` | `market_cap_usd__c`, `annual_revenue_usd__c`, `daily_volatility_pct__c` (UpIsBad) | All |
| Business_Firmographics_Signals | `ZoomInfo` | `BT_Zoominfo_Firmographics__dlm` | `account_id__c` | `profile_month__c` | `linkedin_followers__c` and any headcount/revenue Number field | All |
| | `Harmonic` | `BT_Harmonic_Company_Signals__dlm` | `account_id__c` | `profile_month__c` | `traction_score__c`, `headcount__c`, `est_valuation_usd__c`, `total_raised_usd__c` | Mostly Business |
| | `BoardEx` | `BT_Boardex__dlm` | `account_id__c` | `profile_month__c` | `board_size__c`, `board_independence_pct__c`, `board_avg_tenure_years__c` | All |
| | `UserGems` | `BT_UserGems_Job_Changes__dlm` | `account_id__c` | (event: `event_date__c`) | raw `opportunity_score__c`, `relationship_risk_score__c` | Mostly Business |
| | `Demandbase` | `BT_Demandbase_Intent_Signals__dlm` | `account_id__c` | (event: `profile_week__c`) | raw `intent_score__c`, `unique_researchers__c` | Mostly Business |
| | `GraphOut`, `GraphIn` | `BT_Synth_Relationship_Graph__dlm` (same DMO twice) | `src_account_id__c` / `dst_account_id__c` | (event) | raw `edge_weight__c`, `confidence_pct__c` | All |
| Engagement_Offers_Enrichment | `Gong` | `BT_Gong_Call_Sentiment__dlm` | `account_id__c` | (event: `profile_week__c`) | raw `deal_risk_score__c`, `call_count_last_7d__c`, `total_talk_time_minutes__c` | All |
| | `OfferEligibility`, `OfferHistory` | `BT_Offer_Eligibility__dlm`, `BT_Offer_Eligibility_History__dlm` | `account_id__c` | (event: `start_date__c`) | raw probabilities | All |

Calls made here (flagged for the user at handoff): Esri and the graph each use two objects over one DMO because a single relationship cannot hold two keys; no enrichment objects are added to the existing models, because the four domain models already carry the enrichment and the spec's "enrichment that must be added" has no concrete case; each `<Base>_Enriched` mirrors its base's `agentEnabled`.

---

### Task 1: Library, REST client and payload builders

**Files:**
- Create: `Semantic_Models/sdm_lib.py`, `Semantic_Models/tests/test_lib.py`, `Semantic_Models/AGENTS.md`, `Semantic_Models/README.md` (stubs, filled in Task 10)

**Interfaces:**
- Produces (all in `sdm_lib.py`):
  - `ORG = "jdo-gj9q5q"`; `token_and_instance(org: str = ORG) -> tuple[str, str]`
  - `api(method: str, path: str, body: dict | None = None) -> tuple[int, Any]` (urllib; supports DELETE; path begins `/services/data/...`)
  - `sql(statement: str) -> list[list]` (POST `/services/data/v66.0/ssot/query-sql`, returns `data`)
  - `semantic_view(model: str, dims: list[str], measures: list[str], where: str | None = None) -> str` building `SELECT * FROM SEMANTIC_VIEW("<model>" DIMENSIONS <d> AS d0 … MEASURES <m> AS m0 …)` (aliases `d0..`, `m0..`)
  - `dim(api, label, field, description, dtype="Text", visible=True) -> dict`; `meas(api, label, field, description, agg, direction="Up", sentiment=None, decimals=2) -> dict` (omits `sentiment` when `None`)
  - `data_object(api, label, dmo, description, dims, meas=(), filters=None) -> dict` (adds `filterLogic: "1"` iff `filters`)
  - `relationship(api, left, right, left_field, right_field, cardinality) -> dict` (`joinType: "AUTO"`)
  - `calc_dim(api, label, expr, dtype, description) -> dict`; `calc_meas(api, label, expr, description, direction="Up", sentiment=None) -> dict`
  - `merge_business_preferences(existing: str | None, new_lines: list[str]) -> str` (keeps existing text, appends only lines not already present, idempotent)
  - `apply_model(payload: dict) -> dict` (GET; PUT if 200 else POST; GET read-back and return it; raise `RuntimeError` with the API message on any non-2xx, and on failure of a POST leave no model behind)
  - `delete_model(api_name: str) -> int`; `list_models() -> list[str]`

- [ ] **Step 1: Write failing tests** in `tests/test_lib.py`: `test_meas_omits_sentiment_when_none` (no `sentiment` key; `SentimentTypeUpIsGood` kept), `test_relationship_is_auto_join`, `test_data_object_filter_has_filter_logic`, `test_merge_bp_keeps_existing_and_is_idempotent` (existing `"# a\n# b"` + `["# b","# c"]` → `"# a\n# b\n# c"`, merging twice gives the same string), `test_semantic_view_sql` (exact string for one dim and one measure, with `where`), `test_token_regex_ignores_table_borders` (feed a boxed-table sample; assert the `00D…` token is returned unchanged).
- [ ] **Step 2: Run** `cd Semantic_Models && python -m pytest tests/test_lib.py -q`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `sdm_lib.py` per the interfaces. Dimension/measure field shapes follow a dump of an existing model, e.g. `GET /services/data/v67.0/ssot/semantic/models/Trades`: keep only keys the POST accepts (`apiName, label, description, dataObjectFieldName, dataType, displayCategory, semanticDataType: "None", sortOrder, isVisible`, and for measures `aggregationType, decimalPlace, directionality, sentiment`). Round-trip one temp `ZZ_Lib_Probe` model through `apply_model` twice and `delete_model` to confirm the enum values accepted for `directionality` (record them as constants `DIRECTIONS`).
- [ ] **Step 4: Run** the same command. Expected: all PASS; `list_models()` shows no `ZZ_` entry.
- [ ] **Step 5: Commit** `feat(semantic-models): REST client and payload builders`.

### Task 2: Extension override capability probe

Closes the spec's open point: can sentiment, visibility and `businessPreferences` be overridden from an extension?

**Files:**
- Create: `Semantic_Models/probe_overrides.py` (throwaway, committed with its result recorded in the README), `Semantic_Models/tests/test_overrides_recorded.py`

**Interfaces:**
- Consumes: `sdm_lib.apply_model`, `delete_model`, `meas`, `dim`, `data_object`.
- Produces: constant `OVERRIDABLE: frozenset[str]` in `sdm_lib.py`, a subset of `{"Description", "Visibility", "Sentiment", "BusinessPreferences"}`, set from the probe result.

- [ ] **Step 1: Write the failing test** `test_overridable_matches_recorded_probe`: loads `README.md`'s "Verified overrides" line and asserts it equals `sorted(sdm_lib.OVERRIDABLE)`; also asserts `"Description" in OVERRIDABLE` (verified 2026-12-15).
- [ ] **Step 2: Run** it. Expected: FAIL (constant missing).
- [ ] **Step 3: Implement the probe.** Create `ZZ_Probe_Base` (Account object with one dim and one measure, `businessPreferences: "# base rule"`), then `ZZ_Probe_Ext` redefining the object with `baseModelApiName` and `semanticOverridePolicyType: "Merge"`, the dim with `overriddenProperties: ["Visibility"]` and the measure with `overriddenProperties: ["Sentiment"]` (both `Merge`), and its own `businessPreferences: "# ext rule"`. Read the merged GET: record which properties changed, and whether the BP is merged, replaced or ignored. Delete extension then base in a `finally`. Set `OVERRIDABLE` accordingly and write the one-line result to the README.
- [ ] **Step 4: Run** the test. Expected: PASS; `list_models()` clean.
- [ ] **Step 5: Commit** `feat(semantic-models): record extension override capabilities`.

### Task 3: Patterns, source table and payload builder

**Files:**
- Create: `Semantic_Models/patterns.py`, `Semantic_Models/sources.py`, `Semantic_Models/build.py`, `Semantic_Models/sdm.py`, `Semantic_Models/tests/test_patterns.py`

**Interfaces:**
- Consumes: Task 1 builders.
- Produces:
  - `patterns.hub_objects() -> list[dict]`: `Account` (DMO `ssot__Account__dlm`, dims `Account_Id`←`ssot__Id__c`, `Account_Name`←`ssot__Name__c`, `Record_Type_Id`←`ssot__RecordType__c`, `Is_Person_Account`←`IsPersonAccount__c`, `Person_Contact_Id`←`PersonContactId__c`, `Billing_Postal_Code`←`BillingPostalCode__c`, `Mailing_Postal_Code`←`PersonMailingPostalCode__c`, `Data_Source_Object`←`ssot__DataSourceObjectId__c`; filter `Account.Data_Source_Object Equals 'Account'`), `Household_Membership` (`ssot__AccountContact__dlm`: `HM_Id`←`ssot__Id__c`, `HM_Household_Id`←`ssot__AccountId__c`, `HM_Individual_Id`←`ssot__IndividualId__c`), `Household` (`ssot__Account__dlm` again: `Household_Id`, `Household_Name`)
  - `patterns.hub_relationships() -> list[dict]`: `Account_to_Membership` (Account.`Person_Contact_Id` → Household_Membership.`HM_Individual_Id`, OneToMany) and `Membership_to_Household` (`HM_Household_Id` → `Household_Id`, ManyToOne)
  - `patterns.account_segment() -> dict` (calc dim `Account_Segment_clc`, label "Account Segment", the CASE from Global Constraints)
  - `patterns.latest_snapshot(source: Source) -> tuple[dict, list[dict]]`: the `<Obj>_Is_Latest_clc` Boolean calc dim `[Obj].[Date] = {FIXED [Obj].[Key] : MAX([Obj].[Date])}` plus one `Latest_<Metric>_clc` calc measure per latest metric (`AVG(IF [flag] THEN [Obj].[m] END)` or `SUM(…)`, `COUNT_DISTINCT` for distinct metrics)
  - `patterns.coverage_lines(sources: list[Source]) -> list[str]`: `#`-prefixed BP lines naming each source's applicable segments, the current-vs-trend rule ("use Latest … for current values; raw (All Snapshots) measures only for trends"), the household path, and the `No CRM Account` explanation
  - `sources.Source` dataclass (`name, model, dmo, key, date, latest_metrics, applies_to, event`), `sources.SOURCES: dict[str, Source]`, `sources.MODELS: dict[str, list[str]]`
  - `build.build_model(name: str) -> dict` and `build.main()` writing `payloads/<name>.json` (sorted keys, 2-space indent); `fields/<DMO>.json` format: `{"<field>": {"label": str, "description": str, "visible": bool, "agg": str, "direction": str, "sentiment": str | null}}`; objects are generated from `dmo_snapshots/<DMO>.json` (Number → measure, everything else → dimension; a Number field with no `agg` in its metadata is a build error)
  - `sdm.py` CLI subcommands `build`, `apply <model>` (apply_model + verify), `verify <model>`, `delete <model>`, `backup`

- [ ] **Step 1: Write failing tests** in `tests/test_patterns.py`: `test_account_segment_expression_lists_all_eight_record_types`; `test_latest_snapshot_expression_for_moodys_style_source` (exact `FIXED` expression for a fake Source); `test_distinct_metric_uses_count_distinct`; `test_hub_filter_and_logic`; `test_coverage_lines_name_person_only_source` (a CoreLogic-style Source yields a line containing `Person` and `only`); `test_build_fails_on_number_without_agg`; `test_event_source_has_no_latest_calcs`.
- [ ] **Step 2: Run** `python -m pytest tests/test_patterns.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** the modules. `build_model` assembles: hub objects/relationships/segment, each source's generated object + `Account_to_<Obj>` OneToMany relationship (`Account.Account_Id` → the object's key dim; Esri objects use `Billing_Postal_Code` / `Mailing_Postal_Code`; `GraphOut`/`GraphIn` use `src_`/`dst_` keys), latest calcs, `businessPreferences` from `coverage_lines`, model description. Raw measures are relabelled `<Metric> (All Snapshots)` with the description prefixed "For trends only." for profile sources. Keys and internal fields (`record_id`, `KQ_*`, `org_id`, `DataSource*`, `InternalOrganization`, `generated_at__c`) are `isVisible: false`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(semantic-models): patterns, source table and payload builder`.

### Task 4: `Wealth_Household_Enrichment`

**Files:**
- Create: `Semantic_Models/dmo_snapshots/<DMO>.json` and `fields/<DMO>.json` for the six sources; `payloads/Wealth_Household_Enrichment.json`; `tests/questions.json` entries; `tests/test_payloads.py`, `tests/test_live.py`

**Interfaces:**
- Consumes: Task 3 (`build.build_model`, `sdm.py apply`).
- Produces: `tests/test_payloads.py` invariants reused by Tasks 5–8, and `tests/test_live.py::test_question[<id>]` driven by `tests/questions.json` entries `{"id", "model", "dims": [...], "measures": [...], "truth_sql": "...", "tolerance": 0.005, "expect": optional literal}`.

- [ ] **Step 1: Write failing offline tests** in `tests/test_payloads.py`, parametrized over `payloads/*.json`: unique `apiName` per object, dimension, measure and calc; every visible dimension, measure, object, calculation and the model has a non-empty description; every measure has `directionality`; no `SentimentNone` anywhere; no `joinType` other than `AUTO`; the `Account` object has the filter and `filterLogic`; `Account_Segment_clc` exists; `businessPreferences` contains each source's name; each profile source has an `_Is_Latest_clc` and a `Latest_*_clc` per metric, and no event source has them. Plus `test_wealth_coverage_rules`: BP says CoreLogic is `Person` only and Plaid has no `Household`; `test_plaid_has_distinct_account_count` (a `CountDistinct` measure on `held_away_account_id__c`).
- [ ] **Step 2: Add live questions** to `questions.json` (SQL truth, with `expect` from the spec as a 2026-12-15 sanity check): `account_segment_counts` (dims `Account_Segment_clc`, measure distinct `Account_Id`; Person 25,432 / Household 5,095 / Business 5,722 / Unclassified 531); `msci_latest_esg_by_segment` (Person 6.59, Household 6.05, Business 5.97, Unclassified 6.07, No CRM Account 5.95); `msci_latest_rating_distribution` (A 1974, AA 956, AAA 413, B 1639, BB 2771, BBB 3046, CCC 795); `plaid_latest_balance_total` (27,708,911,337.69); `plaid_distinct_held_away_accounts`; `mgp_latest_goal_total` (147,349,163,787); `claritas_latest_wealth_score` (34.33); `corelogic_latest_value_total` (12,679,284,995) and `corelogic_by_segment_household_is_null`; `esri_latest_wealth_index` (117.09); `household_path_sample` (ten persons resolve to the household name SQL gives via `ssot__AccountContact__dlm`); `segment_total_equals_fact_total` (sum over segments of Plaid balance equals the unsegmented total, covering No CRM Account). `tests/test_live.py` runs each via `sdm_lib.semantic_view` and `sdm_lib.sql`, skips unless `SDM_LIVE=1`, asserts within `tolerance` (relative), and records elapsed seconds.
- [ ] **Step 3: Run** `python -m pytest tests -q`. Expected: FAIL (no payload, no fields files).
- [ ] **Step 4: Snapshot and describe.** For each of the six DMOs, save `GET /services/data/v67.0/ssot/data-model-objects/<DMO>` into `dmo_snapshots/` and write `fields/<DMO>.json`: a description for every visible field (what it is, unit, direction, grain, source), `agg` for every Number, `direction`/`sentiment` where there is a good/bad direction. Add the six `Source` entries from the table to `sources.py`.
- [ ] **Step 5: Build and apply.** `python sdm.py build && python sdm.py apply Wealth_Household_Enrichment`. Expected: exits 0, read-back equals payload for descriptions, `businessPreferences`, filter, `agentEnabled`. Run `apply` a second time; the read-back must be identical (idempotent).
- [ ] **Step 6: Run offline then live.** `python -m pytest tests -q` then `SDM_LIVE=1 python -m pytest tests/test_live.py -q -k "wealth or msci or plaid or mgp or claritas or corelogic or esri or household or segment"`. Expected: PASS; each query under 20 s end to end (spec gate: 8–16 s). A query over the gate is reported with its source name; do not add a transform without the user's approval.
- [ ] **Step 7: Agent check.** Through the Tableau Next MCP `analyze_data` on `Wealth_Household_Enrichment`, ask: "What is the current ESG score for business customers?", "How has total held-away balance trended over the last 6 months?", "What is the CoreLogic property value for households?", "Which household has the most members with MoneyGuidePro plans?". Inspect `troubleshootingInfo.query` for the `Latest_*` measure, the `Is_Latest` filter and the Segment filter on the first; raw measure on the second; a no-data/persons-only answer on the third. Retry once on MCP timeouts. Save question, query and verdict in `tests/agent_checks.md`.
- [ ] **Step 8: Commit** `feat(semantic-models): Wealth_Household_Enrichment`.

### Task 5: `Risk_Credit_Enrichment`

**Files:**
- Create: DMO snapshots and `fields/` for WorldCheck, DNB, Moodys; `payloads/Risk_Credit_Enrichment.json`; more `questions.json` entries

**Interfaces:**
- Consumes: Tasks 3–4. Produces: model `Risk_Credit_Enrichment`.

- [ ] **Step 1: Add failing live questions:** `worldcheck_latest_sanctions_hits` (179), `moodys_latest_market_cap_by_segment` (Person 30,481,177.86; Household 44,545,335.31; Business 379,129,288.10; Unclassified 320,659,904.92), `dnb_latest_paydex_by_segment` (Business ≈ 73.91, Household ≈ 75.41, SQL is truth), `dnb_rating_distribution_latest` (grouped by `dnb_rating__c` with the latest flag as `where`). Add `test_risk_coverage_rules` (BP names WorldCheck, D&B and Moody's as applying to all account types, per the spec's coverage table, and states that values are per account type so the agent reports the segment it was asked about).
- [ ] **Step 2: Run** the offline suite. Expected: FAIL.
- [ ] **Step 3: Snapshot, describe and add `Source` entries**, build, apply (twice, second must be identical).
- [ ] **Step 4: Run** offline + `SDM_LIVE=1 … -k "worldcheck or moodys or dnb"`. Expected: PASS within the time gate.
- [ ] **Step 5: Agent check** (append to `agent_checks.md`): "Which accounts currently have sanctions hits?", "What is the average Paydex for businesses?", "How has Moody's market cap changed for Business accounts over time?".
- [ ] **Step 6: Commit** `feat(semantic-models): Risk_Credit_Enrichment`.

### Task 6: `Business_Firmographics_Signals`

**Files:**
- Create: DMO snapshots and `fields/` for ZoomInfo, Harmonic, BoardEx, UserGems, Demandbase, the graph; `payloads/Business_Firmographics_Signals.json`; more `questions.json` entries

**Interfaces:**
- Consumes: Tasks 3–4. Produces: model `Business_Firmographics_Signals`.

- [ ] **Step 1: Add failing live questions:** `zoominfo_latest_linkedin_followers` (143,588,790), `boardex_latest_board_size` (2.55 overall; Person 1, Household 6.15, Business 6.36), `harmonic_latest_traction` (37.15), `demandbase_raw_intent_avg` (event, raw; truth = plain `AVG(intent_score__c)`), `usergems_event_count_by_type`, `graph_edges_out_vs_in_for_account` (an account's outbound count via `GraphOut` equals SQL on `src_account_id__c`; inbound equals SQL on `dst_account_id__c`). Add `test_event_sources_have_raw_measures_only`.
- [ ] **Step 2: Run** offline suite. Expected: FAIL.
- [ ] **Step 3: Snapshot, describe, add `Source` entries**, build, apply twice.
- [ ] **Step 4: Run** offline + `SDM_LIVE=1 … -k "zoominfo or boardex or harmonic or demandbase or usergems or graph"`. Expected: PASS within the time gate.
- [ ] **Step 5: Agent check:** "What is the current traction score for Business accounts?", "Which companies had job-change events last quarter?", "How has intent score trended for our top accounts?".
- [ ] **Step 6: Commit** `feat(semantic-models): Business_Firmographics_Signals`.

### Task 7: `Engagement_Offers_Enrichment`

**Files:**
- Create: DMO snapshots and `fields/` for Gong and both offer DMOs; `payloads/Engagement_Offers_Enrichment.json`; more `questions.json` entries

**Interfaces:**
- Consumes: Tasks 3–4. Produces: model `Engagement_Offers_Enrichment`.

- [ ] **Step 1: Add failing live questions:** `gong_raw_deal_risk_avg` (event, raw; truth = plain average, not the 17.21 latest figure), `gong_call_count_by_segment`, `offer_eligibility_probability_by_segment`, `offer_history_rows_per_month` (trend question reaches history). Add a test that no `Latest_*_clc` exists in this model.
- [ ] **Step 2: Run** offline suite. Expected: FAIL.
- [ ] **Step 3: Snapshot, describe, add `Source` entries**, build, apply twice.
- [ ] **Step 4: Run** offline + `SDM_LIVE=1 … -k "gong or offer"`. Expected: PASS within the time gate.
- [ ] **Step 5: Agent check:** "What is the average customer talk ratio by segment?", "Which accounts have the highest conversion probability for offers right now?".
- [ ] **Step 6: Commit** `feat(semantic-models): Engagement_Offers_Enrichment`.

### Task 8: Backups and baseline for the five existing models

**Files:**
- Create: `Semantic_Models/backups/<Base>.v67.0.json` (×5), `tests/baseline.json`

**Interfaces:**
- Consumes: `sdm.py backup`. Produces: `baseline.json` entries `{"model", "dims", "measures", "rows"}` (three questions per model, results captured from the base models before any extension exists) and `backups/` copies used by Task 9.

- [ ] **Step 1: Write failing test** `test_backups_and_baseline_exist` (five backups, each valid JSON with the model's `apiName`; `baseline.json` has ≥3 entries per model with non-empty `rows`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement `sdm.py backup`** (GET each of `Financial_Accounts`, `Transactions`, `Trades`, `Web_Engagements`, `CSAT_NPS_Model` and save) and `sdm.py baseline` (run three `SEMANTIC_VIEW` questions per model, each using an existing measure with one dimension, and save rows). Run both.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `chore(semantic-models): back up existing models and capture baseline answers`.

### Task 9: `<Base>_Enriched` extensions with AI context

**Files:**
- Create: `Semantic_Models/existing/<Base>.json` (×5), `payloads/<Base>_Enriched.json` (×5); `tests/test_existing.py`

**Interfaces:**
- Consumes: Task 2 `OVERRIDABLE`, Task 8 backups and baseline. `existing/<Base>.json` format: `{"description", "objects": {"<ObjApi>": {"description", "fields": {"<FieldApi>": {"description", "visible": bool?, "sentiment": str?}}}}, "bp_lines": [str], "calc_descriptions": {...}}`.
- Produces: models `Financial_Accounts_Enriched`, `Transactions_Enriched`, `Trades_Enriched`, `Web_Engagements_Enriched`, `CSAT_NPS_Model_Enriched`; `build.build_extension(base: str) -> dict`.

- [ ] **Step 1: Write failing tests** in `tests/test_existing.py`: `test_every_visible_field_described_after_merge` (base description or override, non-empty, for each backup); `test_overrides_carry_markers` (each overridden object has `baseModelApiName` and `semanticOverridePolicyType: "Merge"`; each overridden field has `overriddenProperties` listing exactly the changed properties and `Merge`); `test_only_overridable_properties_are_overridden` (every property listed is in `OVERRIDABLE`); `test_existing_bp_preserved` (Transactions' and Trades' base `businessPreferences` text is a prefix-subset of the extension's, when BP is overridable; otherwise the BP properties are listed in `PUT_FALLBACK`); `test_base_agent_enabled_mirrored`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Write the five `existing/*.json`.** Cover every visible field of every object in the backup (Financial_Accounts has about 150 dimensions and 36 measures across 8 objects; start from each field's label, type and DMO name, and keep wording factual and unit-aware). Set `visible: false` for keys and internal fields; add `sentiment` to measures with a clear direction; add the household/segment BP lines only where the model has an `Account` object. Implement `build_extension`, then `build`.
- [ ] **Step 4: Apply each extension** with `sdm.py apply`. If a property in `PUT_FALLBACK` exists, apply it to the base with `GET` → modify → `PUT` using the Task 8 backup, after the user confirms (this rewrites an existing model).
- [ ] **Step 5: Verify** for each base: GET is byte-identical to its Task 8 backup (excluding server timestamps); every `baseline.json` question returns identical rows on the base and on `<Base>_Enriched`; the extension GET shows the new descriptions.
- [ ] **Step 6: Agent check:** one question per extension through `analyze_data`; pre-change answers match.
- [ ] **Step 7: Commit** `feat(semantic-models): AI-context extensions for existing models`.

### Task 10: Documentation, consumer list and full gate

**Files:**
- Modify: `Semantic_Models/README.md`, `Semantic_Models/AGENTS.md`, root `README.md` (component list), `CHANGELOG.md` (newest entry first, "Dec 2026")
- Create: `Semantic_Models/CONSUMERS.md`

- [ ] **Step 1: Document** commands (`build`, `apply`, `verify`, `delete`, `backup`, `baseline`), the pattern (hub filter, segment, latest snapshot, event streams), `Verified overrides` from Task 2, the coverage table, the performance table (query seconds per source from Task 4–7 live runs), and the pitfalls list (SentimentNone, AUTO joins, `filterLogic`, `synonyms` dropped, `query_semantic_data_model` cannot see calculated dimensions, extension override markers, delete extension before base).
- [ ] **Step 2: Find consumers** of the five base models: `grep -rIl -e Financial_Accounts -e "\bTransactions\b" -e "\bTrades\b" -e Web_Engagements -e CSAT_NPS_Model --include='*.agent' --include='*.json' --include='*.md' --include='*.ts' --include='*.tsx' --include='*.cls' .` Record each hit, and the model it uses, in `CONSUMERS.md` with "repoint to `<Base>_Enriched`" for the user's decision. Do not edit the consumers.
- [ ] **Step 3: Full gate.** `python -m pytest tests -q` (offline) and `SDM_LIVE=1 python -m pytest tests -q` (live); both PASS. `list_models()` contains the four new models, five extensions and no `ZZ_` model.
- [ ] **Step 4: Open the PR** from `feat/semantic-models` with the validation table (SDM value, SQL value, seconds per question) in the body.
- [ ] **Step 5: Commit** `docs(semantic-models): README, AGENTS, consumers and changelog`.

---

## Self-review notes

- Spec coverage: goals 1–4 → Tasks 4–7 and 9; latest-snapshot, hub filter, segment, BP → Task 3; extension override and its open sub-questions → Tasks 2 and 9; validation 1–4 → Tasks 4–9 steps; performance gate → Tasks 4–7 step 6; probes deleted → Global Constraints; consumers repoint → Task 10; "Where things live" → File Structure.
- Names used across tasks are defined once in Task 1 and Task 3 interfaces (`apply_model`, `semantic_view`, `build_model`, `build_extension`, `OVERRIDABLE`).
