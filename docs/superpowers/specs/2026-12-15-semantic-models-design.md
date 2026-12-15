# Semantic models for the enrichment datasets: design

Date: 2026-12-15. Org: `jdo-gj9q5q` (API v67.0). Status: **open items closed (rev 3), awaiting approval.** Rev 2 and rev 3 changes are marked "(rev 2)" and "(rev 3)".

## Intent

Make the enrichment data and the work done so far usable through semantic data models (SDMs) by MCP clients, the Visualization and Analytics agent, Coworker, and the REST APIs, with enough AI context that an agent picks the right field and gets the right answer without being coached.

Today none of the 21 enrichment `BT_*` DMOs appear in any SDM, and the existing SDMs carry little AI context (for example `Financial_Accounts`: 1 of 8 objects has a description).

## Goals

- Four new domain SDMs covering the enrichment DMOs, each joined to the account hub and, where it applies, to the household.
- The five existing SDMs that overlap this work (`Financial_Accounts`, `Transactions`, `Trades`, `Web_Engagements`, `CSAT_NPS_Model`) get the same AI-context pass without structural change; enrichment that must be added to them goes in extension models (rev 2).
- Current-state questions return current-state answers by construction, and trend questions still reach history.
- Every model is checked by asking the Analytics Agent real questions and comparing the answers with SQL.

## Non-goals

- No new Data 360 objects or transforms (unless a performance test below fails).
- No Tableau Next dashboards or visualizations.
- No Data Cloud segments, logical views or semantic metrics in this scope (see "Native features", rev 2).
- `BT_Business_Product_Recommendations` and `BT_Personal_Product_Reco_Training` are excluded: their `accountid__c` values (`B-000001`, `P-000001`) match no account.
- No restructuring of the existing SDMs.

## Anti-goals (a failure even if it technically works)

- An agent that silently averages across snapshots when asked for a current value.
- An agent that answers "a household's DUNS rating" or "a business's net worth" because coverage ignores account type.
- Web or identity profile rows counted as customers (rev 2).
- Overwriting guidance already in an existing model's `businessPreferences`.

## Facts this design rests on (verified 2026-12-15)

- **Join key.** Every enrichment DMO except Esri has `account_id__c`, matching `ssot__Account__dlm.ssot__Id__c` at 100%. The relationship graph uses `src_account_id__c` and `dst_account_id__c`. Esri has no account key: `branch_zip__c` matches `BillingPostalCode__c` (28.2K accounts) and `PersonMailingPostalCode__c` (25.4K accounts).
- **Household path (verified in an SDM, rev 2).** Households are Accounts with record type `IndustriesHousehold` (5,095). Person to household: `Account.PersonContactId__c` to `ssot__AccountContact__dlm.ssot__IndividualId__c`, then `.ssot__AccountId__c` is the household (24,654 persons in 4,951 households). In an SDM this is two relationships with the **same DMO (`ssot__Account__dlm`) under two apiNames** (`Account`, `Household`). Sample persons resolved to the correct household names. `ssot__Household__dlm` and `ssot__PartyRelatedParty__dlm` are empty paths and are not used.
- **`ssot__Account__dlm` is not only CRM accounts (rev 2).** It has 37,660 rows but 37,027 distinct ids. Rows come from `Account` (36,780), plus web and identity sources (`CumulusWebsite_userProfile`, `CumulusRTOM_identity`, `CumulusWebsite_Identity`, `CumulusWebProfilesSQL_user`, `PartyRelationshipGroup`; 880 rows). Those rows have no record type, and one source alone puts 652 rows on 26 ids. 529 CRM `Account` rows also have no record type (business-like names, no flags). Fact tables such as MSCI contain 244 ids that belong to the web/identity rows, not to CRM accounts.
- **Coverage differs by source and account type (rev 2).**

  | Source | Applies to |
  |---|---|
  | CoreLogic | Persons only (no Business, no Household) |
  | Plaid held-away | Business and Person; no Household |
  | Claritas | Person, Business and Household |
  | MSCI, D&B, ZoomInfo, Moody's, WorldCheck, BoardEx, Gong, Offers, relationship graph, MoneyGuidePro | All account types |
  | Harmonic, UserGems, Demandbase | Mostly Business, low coverage |
- **Time series.** Each enrichment DMO holds 8 monthly (or weekly, daily) snapshots per account.
- **API behaviour.** Descriptions, sentiment, directionality, `isVisible`, `agentEnabled` and model-level `businessPreferences` persist. A structured `synonyms` field and `tags` are silently dropped. Create is POST; PUT replaces an existing model. Model-level relationships must use `joinType: AUTO` (explicit join types only inside logical views). An object-level `filters` list requires a `filterLogic` string such as `"1"`. `sentiment: SentimentNone` is rejected on a measure; omit the field. See memory `sdm-api-ai-context-fields`.
- **Native latest-snapshot works (re-verified through the account join, rev 2).** `[Profile_Month] = {FIXED [Account_Id] : MAX([Profile_Month])}` plus a latest-only measure matches SQL for every segment (Person 6.59, Household 6.05, Business 5.97, Unclassified 6.07 on MSCI; Moody's market cap and all counts match exactly). Text fields work by grouping on the field with the latest flag as a filter: MSCI latest ratings returned A 1974, AA 956, AAA 413, B 1639, BB 2771, BBB 3046, CCC 795, equal to SQL. No string `MAX(IF …)` is needed.
- **Performance gate, first two sources (rev 2).** WorldCheck (7.3M rows) latest sanctions hits returned 179, equal to SQL, in about 13.5 s end to end; Moody's (3.4M rows) latest market cap by segment in about 15.9 s. About 9 s of each is CLI overhead. Both pass; no Data 360 transform is needed for them.
- **Extension models work (rev 2).** A model with `baseModels: [{apiName: <base>}]` inherits the base's objects, calculated dimensions and `businessPreferences`. In a probe it added a new object, relationship and measures; queries combined base calculations (`Account Segment`, `Latest ESG Score`) with the new measure, and the base model was unchanged. The org already uses this (`CSAT_NPS_Model_Extended_9fe`, `Web_Engagements_Extended_9fe`). **Extension description override works (rev 3).** In a probe, an extension that redefines `Account` with `baseModelApiName`, `semanticOverridePolicyType: "Merge"` and, on each overridden field, `overriddenProperties: ["Description"]` plus `semanticOverridePolicyType: "Merge"` changed the object and `Account_Name` descriptions. The merged model returned the new text; the base model still returned its original. Omitting the override markers fails with "duplicate field API names". Fields that were not redefined kept their base descriptions. Sentiment and visibility overrides were not separately tested; the org's own extension models use `overriddenProperties: ["Visibility"]`, so visibility is expected to work the same way.
- **Performance gate, all sources (rev 3).** Every remaining source was timed through one probe model, with the latest-snapshot flag and a latest measure, each compared with SQL on the fact table: Boardex (1.14M rows), Claritas (290K), Corelogic (76K), Demandbase (338K), ZoomInfo (92K), Plaid (532K), MoneyGuidePro (1.15M), Gong (1.95M), Harmonic (5K) and Esri (107K, zip join). All 10 matched SQL (for example Plaid latest balance 27,708,911,337.69; MoneyGuidePro 147,349,163,787; Gong deal risk 17.21). Overall and by-segment queries took 8 to 16 s end to end, including about 9 s of CLI overhead, against 5 to 14 s for the equivalent SQL. No source needs a Data 360 transform. One run took 147 s because the network dropped; it succeeded on retry in 7 s.

## Native features considered (rev 2)

| Feature | Decision | Why |
|---|---|---|
| Data Cloud segments (`list_segments`, about 24) | Not used | They are activation audiences, mostly dynamic with zero or small counts. They do not give an agent a field to group or filter by. |
| Object-level filters | **Used** | The `Account` object is filtered to `ssot__DataSourceObjectId__c = 'Account'`, which removes web/identity rows and duplicate ids. |
| Extension models (`baseModels`) | **Used** for adding enrichment to existing models | Leaves the base model and its agent behaviour untouched. |
| Logical views | Not used | The household join works with AUTO relationships. Revisit only if a join needs an explicit type. |
| Semantic metrics (`semanticMetrics`) | Deferred | Tableau Pulse feature, not needed for agent answers. |
| Data 360 calculated insights or transforms | Fallback only | Latest-snapshot calculations passed the performance gate for the two largest sources. |

## Approaches considered

1. One large enriched Customer 360 model. Rejected: wide, ambiguous joins, worse agent field selection.
2. **Domain models plus enriched existing models. Chosen (you picked it).**
3. Enrich existing models only. Rejected: leaves the enrichment unreachable.

For the time series: SDM-native latest-snapshot (chosen after testing), versus Data 360 "latest" transforms (about 8 objects), versus instructions only. Transforms stay as the fallback for any source that fails the performance test.

For changing existing models (rev 2): GET, modify, PUT (replaces the whole model, backups required) versus extension models (additive, base untouched). Extension models are chosen wherever objects, relationships or calculations are added. Description-only changes to existing fields also use an extension (rev 3): it can override the base description, so no existing model is rewritten.

## Design

### New models

| Model (apiName) | Enrichment objects | Notes |
|---|---|---|
| `Wealth_Household_Enrichment` | MoneyGuidePro, Plaid held-away, MSCI ESG, Claritas, CoreLogic, Esri | Joins to Account, and to Household through AccountContact |
| `Risk_Credit_Enrichment` | WorldCheck AML, D&B, Moody's | |
| `Business_Firmographics_Signals` | ZoomInfo, Harmonic, BoardEx, UserGems, Demandbase, relationship graph | |
| `Engagement_Offers_Enrichment` | Gong, Offer eligibility, Offer eligibility history | |

Each model has `ssot__Account__dlm` as its hub object, filtered to CRM accounts (rev 2), `agentEnabled: true`, `queryUnrelatedDataObjects: Union` consistent with the existing models, and a category.

### Latest-snapshot pattern (profile-type sources)

Applies to MoneyGuidePro, Plaid, MSCI, Claritas, CoreLogic, Esri, WorldCheck, D&B, Moody's, ZoomInfo, Harmonic and BoardEx. For each:

- A hidden-key `Is Latest Snapshot` calculated dimension (Boolean, row level), grouped by the account key (zip for Esri).
- A "Latest <metric>" calculated measure for each key metric, counting only the latest snapshot.
- The raw measure is relabelled "<metric> (All Snapshots)", described as for trends only.
- Text fields (ratings, tiers) are answered by grouping on the field with `Is Latest Snapshot = true`; `businessPreferences` says so. No "Current <field>" calculation is built (rev 2).
- Event streams (Gong, Demandbase, UserGems, offers and history) keep raw measures only, because the trend is the point.

### Account type (rev 2)

Each model gets an `Account Segment` calculated dimension built from the record type:

| Segment | Record types |
|---|---|
| Household | IndustriesHousehold |
| Person | PersonAccount, FSC_Person, SDO_Person |
| Business | IndustriesBusiness, FINS_Entity, SDO_Account_Simple, SDO_Account_Partner |
| Unclassified | CRM account with no record type (531 accounts) |
| No CRM Account | Fact row whose id matches no CRM account (web/identity profiles) |

The last bucket is needed because the Account object is filtered: without it, unmatched fact rows fall into the catch-all branch and inflate Unclassified (this was the cause of the earlier unexplained 6.09 vs 5.99 mismatch). Counts: Person 25,432, Household 5,095, Business 5,722, Unclassified 531, all equal to SQL. The Unclassified rows are a CRM data-quality issue to report, not to fix here.

`businessPreferences` in each model states, per source, which segments it applies to (see the coverage table), so an agent does not answer "a household's CoreLogic value".

### AI context applied to every model

- A description on the model, every object, every visible field and every calculation, written for an agent: what it is, units, direction ("higher is better"), grain and source.
- Sentiment and directionality on every measure (omit sentiment when it is neutral).
- `isVisible: false` on keys and internal fields (`record_id`, `KQ_*`, `org_id`, `DataSource*`, `InternalOrganization`).
- `businessPreferences` as the home for synonyms and rules: which measure to use for current versus trend questions, account-type scoping, the household path, and a short glossary. Written as `#`-prefixed lines, merged into (never replacing) any existing guidance.

### Existing models (rev 2)

- Enrichment added to an existing model: a new extension model (`<Base>_Enriched`) with `baseModels` pointing at it. The base is not modified.
- AI-context pass on existing fields (rev 3): the same `<Base>_Enriched` extension redefines each object with `baseModelApiName` and `semanticOverridePolicyType: "Merge"`, and each described field with `overriddenProperties: ["Description"]` and `Merge`. The base is not rewritten, so no PUT or backup is needed for descriptions; `GET` of the base is still saved as a reference copy. If an existing model has no extension yet, one is created for it. If a later check shows a property (sentiment, `businessPreferences`) is not overridable this way, that one property falls back to `GET`, modify, `PUT` with a backup.
- Consumers that point at the base model name do not see the extension's descriptions. Agents and MCP calls for those models must be repointed at `<Base>_Enriched`. This is a deployment step, listed in the plan.

### Where things live

A new `Semantic_Models/` directory, following the repo's per-component layout (`AGENTS.md`, `README.md`): payload JSON per model, a small builder script that applies them with read-back verification, `backups/` for the pre-change existing models, and a `tests/` file of agent questions with SQL ground truth.

## Validation (rev 2)

For every model:

1. A read-back confirms descriptions, `businessPreferences`, filters and `agentEnabled` persisted.
2. Direct `SEMANTIC_VIEW("<model>" DIMENSIONS … MEASURES …)` SQL through `/ssot/query-sql` is the main check. It is reliable, scriptable and compared with SQL ground truth. The Data Cloud `query_semantic_data_model` tool does not see calculated dimensions and is not used for checks.
3. Four to six `analyze_data` questions through the Tableau Next MCP, covering a current-state question, a trend question, an account-type question, and a household question where relevant. The generated query (`troubleshootingInfo.query`) is checked for the right measure and filters. The MCP times out or resets on about half its calls; retry once.
4. The existing models are re-asked their pre-change test questions to confirm answers do not change.

**Performance gate (rev 3).** Passed for every source (see Facts). The gate is re-run on each model when it is built, since combined models carry more objects. A source whose latest-snapshot query becomes unusably slow falls back to a Data 360 latest transform for that source only.

## Constraints and risks

- **Account DMO is multi-source (rev 2).** The CRM-only object filter is required in every model, and the hub must be re-checked if new mappings are added to `ssot__Account__dlm`.
- **Orphan fact rows (rev 2).** Some enrichment rows (244 ids in MSCI) belong to web/identity profiles. They appear as "No CRM Account", not as customers.
- **No synonyms field.** Synonyms live in prose, so their effect is probabilistic; the validation questions use synonym phrasing to check it.
- **Plaid grain.** More than one row per account per month (held-away accounts). Latest-snapshot is per account-month, so balances sum correctly, but "count of accounts" must use distinct counts.
- **Beta MCP.** Tableau Next MCP is a beta; validation leans on direct `SEMANTIC_VIEW` SQL for that reason.
- **Extension overrides (rev 3).** Description override is verified; the override markers are required. Consumers of an existing model see the new descriptions only when they use the extension.
- **Esri by segment (rev 3).** The zip join fans out per account, so segment averages are account-weighted; the overall figure is per zip and matched SQL.
- Probe models must be deleted after use (curl DELETE, with the token pulled from the `sf org auth show-access-token` table output, since the `sf` CLI cannot send a bodiless DELETE). Delete extensions before their base.

## Left to the builder

Exact apiNames and labels for fields; wording of descriptions; how to model the Esri zip join (two keys, billing and person mailing); the order in which models are built; whether sentiment and `businessPreferences` can be overridden from an extension.

## Calls I made that you have not yet seen

1. The relationship graph goes in `Business_Firmographics_Signals`.
2. MSCI ESG goes in the wealth model, not the risk model.
3. `Account Segment` is a calculated dimension from record type, with `Unclassified` and `No CRM Account` buckets (rev 2).
4. A new `Semantic_Models/` directory, and backups of existing models committed there.
5. Extension models for additions and for description overrides on existing models; GET, modify, PUT only for any property an extension cannot override (rev 3).
6. The Data 360 transform fallback applies per source, only after a failed performance test.
7. The 531 CRM accounts with no record type are labelled "Unclassified" rather than guessed into Business (rev 2). Their names look business-like and 768 NULL-record-type ids have D&B data, but that includes web/identity rows, so I did not infer a type.
8. The Account object filter is part of the model definition, not an instruction to the agent (rev 2).
