# Snowflake / source-data fixes for the advisor cockpits

## December 2026 relationship coverage

The [relationship seed runbook](../scripts/wealth_graph/README.md) documents two tagged cohorts with 67,025 synthetic links covering the December 15 roster of 36,251 accounts. These counts exclude existing ownership, referral and live CRM contact paths. Use `scripts/wealth_graph/verify_all.sql` after a refresh to compare coverage and keys. Preserve tagged rows when replacing the weekly generator. Publishing the apps does not require rerunning inserts.

The [network guide](ACCOUNT_RELATIONSHIP_NETWORK.md) explains endpoint visibility, directional labels and how financial product ownership determines customer colors.

## October 2026 baseline

Handoff for the Snowflake agent. Every finding below was probed live in Data Cloud
(org `jdo-oe0sdd`, via `DcBridgeRest`) on 2026-10-20. The React home pages are
book-scoped: they join each DMO's account key to `ssot__Account__dlm.ssot__Id__c`
and filter on `ssot__OwnerId__c`. **A row whose account key isn't a real local
Salesforce Account Id (`001am…`, 18-char) is invisible to every cockpit.**

Local account population: **~36,222 accounts** (`001am00002…`). Person books:
Sarah Smith `005am000006ffBpAAI` (10,541) and Justin Chen `005am000003PbFBAA0` (10,909).
Business books: Allen Carter `005am000003PbFDAA0` (5,626) and Jose Sifontes
`005am000003PbCLAA0` (5,087). Use `CSAT_Snowflake` or `Financial_Trades` (both fully
keyed to all 36,222) as the reference list of valid account Ids.

Rule for all ML datasets: **training tables train the model; they are never read by
the UI.** `Churn_Training_Data`, `ML_Attrition_Training_Data` and `CSAT_Prediction_Training`
keep synthetic keys (that's fine there). The last two were regenerated from the live input rows
on 2026-10-24 by `ML_Attrition_Training/` so the models train on what they score. The UI only reads *input* and *output/scoring*
tables, and those must carry real Account Ids.

---

## 1. Product recommendations: ✅ inputs re-keyed 2026-10-23

Was: the business stream read as an output table keyed `B-000001…`, and the personal input covered
only 741 real keys.

Done (generator `Snowflake_Product_Recommendations`, SP `SP_GENERATE_PRODUCT_RECOMMENDATION_INPUTS`,
monthly task `TASK_MONTHLY_PRODUCT_RECOMMENDATION_INPUTS`, `0 4 2 * * America/New_York`, resumed):
- **Inputs carry real Account Ids.** `BUSINESS_PRODUCT_RECOMMENDATION_INPU__dlm` reads 5,725 rows and
  `PERSONAL_PRODUCT_RECOMMENDATION_INPU__dlm` reads 25,424, one per `001am` account (business = non-Household
  business accounts, personal = person accounts; no account on both sides).
- **`BT_Business_Product_Recommendations__dlm` is the business training set**, not an output table.
  It reads `BUSINESS_PRODUCT_RECOMMENDATION_SET` (3,500 labelled rows). Its `B-` keys stay, per the ML rule
  above. All 12 classes now have at least 100 rows (Line_of_Credit 817, Merchant_Services 736 … CDs 100).
- **No batch output table is needed.** The retrained models score one account at a time: the flows
  `DC_Multiclass_Business` and `DC_MLProdPersonal` read the input row by `accountid__c`, and the
  Multiclass Prediction card on the Account page shows the result. No cockpit reads product recommendations yet.

## 2. Attrition, CSAT prediction and enrollments: ✅ inputs backfilled 2026-10-23

Was: `Attrition_Inputs_Snowflake`, `CSAT_Prediction_Input` and `Enrollments` covered only
**159 local accounts** (741 rows total); the rest of the keys were other-org Ids or UUID-like.

Done (generator `Snowflake_Attrition_CSAT_Inputs`, SP `SP_GENERATE_ATTRITION_CSAT_INPUTS`,
monthly task `TASK_MONTHLY_ATTRITION_CSAT_INPUTS`, `0 5 2 * * America/New_York`, resumed):
- `ATTRITION_INPUTS`, `CSAT_ATTRITION_INPUTS` and `ENROLLMENTS` are rewritten monthly for every
  `001am` account in `V_ACCOUNT_ANCHORS`: **36,239 rows each**, 0 NULLs, 0 duplicate or
  non-`001am` keys. Values are grounded in the Cumulus feeds (CSAT/NPS, balances, transactions,
  holdings, Gong, World-Check).
- Live in Data Cloud (federated, `jdo-gj9q5q`): `Attrition_Inputs_Snowflake__dlm`,
  `CSAT_Prediction_Input__dlm` and `Enrollments__dlm` each read 36,239 rows / 36,239 distinct keys.
- `ENROLLMENTS.SNAPSHOT_DATE` = run month's first day (one current row per customer).
- 2026-10-24 (#138): `COMPLAINT_COUNT` no longer saturates at 4 (0 = 78.5%, mean 0.33; was 60% at 4),
  and CSAT `SEGMENT` is spelled `Wealth Management` like the training label.
- Training sets regenerated from these rows (#135, #139): attrition holdout AUC 0.82, CSAT holdout R² 0.74.
  `DC_MLAttrition` and `DC_MLCSAT` call the `*_Latest` models.

Still open (D360 side, not Snowflake):
- Retrain and activate "Predicted CSAT_Score Latest" on the 2026-10-25 `CSAT_Prediction_Training` refresh.
- Re-score so the output DMOs (`Attrition_Prediction__dlm`, `Predicted_CSAT_Output__dlm`)
  get one current row per account.

The dead Jedi stream `Attrition_Inputs_Snowflake` (FAILURE) and its DLO are gone from the org
(confirmed 2026-10-23); `BT_Attrition_Inputs__dll` is the input DMO's only source.

## 3. Heroku (Deposits / Loans / Lines / Investments): ✅ backfilled 2026-10-20

Not a Snowflake task. It's done directly in the Heroku `data-cloud` app's Postgres (schema `Fins`):

- **Source:** all 31,916 open `FinServ__FinancialAccount__c` records. That's the full set
  minus 220 Treasury Management, 3 Merchant Services and 11 Lost/blank records. The standard
  `FinancialAccount` object is a mirror subset of FinServ: 22,348 link back via `LegacyId__c`.
- **What was written:** 12 monthly snapshots (2025-11-01 → 2026-10-01). The latest snapshot equals the CRM balance;
  earlier months are back-derived (amortization for loans, random walks for deposits and
  lines, market returns for investments).

| Table | Rows | Accounts |
|---|---|---|
| `Deposits` | 261,755 | 22,174 |
| `Loans` | 87,255 | 7,334 |
| `Lines` | 9,599 | 823 |
| `investments` | 18,972 | 1,585 |

- **Keys:** `<PRODUCT>-<FinServ Id>` (e.g. `CHK-a7kam…`, `MTG-…`, `HELOC-…`). The `_Latest` streams map
  this key into `ssot__FinancialAccount` / `LoanAccount` / `InvestmentAccount`, where the bare FinServ
  Id already exists from CRM. The prefix avoids overwriting those records. To join back,
  strip everything up to the first `-`. Customer key = `FinServ__PrimaryOwner__c`.
- **Rollback:** every backfill row has `uniqueid` / `UUID` ≥ 1,000,000. Pre-existing rows (≤ 371) are untouched.
- **Rates:** stored in percent, as the existing rows were. Loans with no CRM rate got a typical product rate.
- **Transactions are out of scope here.** They come from Snowflake (see §7). The Heroku
  `Financial_Transactions` stream stays suppressed: it's a Profile-category DLO that can't map to the
  Engagement DMO `ssot__FinancialAccountTransaction`.

## 4. Financial trades: ✅ switched to zero-copy direct access 2026-10-26 (no more nightly incremental)

**Now (2026-10-26):** `BT_Financial_Trades` (`1dsam000000PrFjAAK`) is zero-copy **direct access**
(`dataAccessMode` `DIRECT_ACCESS`, `isAccelerationEnabled` false, no refresh schedule). Queries read Snowflake
`FINANCIAL_TRADES` live, so the incremental watermark failure below can't recur. The history below explains why.
- **Why acceleration was locked:** a data graph needs every object in it cached, so while `Financial_Trades__dlm`
  sat in `Account_DataGraph`, `RT_Web_Engagements` and `RT_Web_Engagementsv2`, the stream had to stay accelerated.
  `Account_Main_DG` (its consumer prompt templates were cleaned up first) was deleted the same day.
- **Mapping moved to a new DMO.** `BT_Financial_Trades__dll` was unmapped from `Financial_Trades__dlm`. That was
  allowed because the DMO has a second source, `Streaming_API_TradeTransaction_D688A535__dll`. It now maps 1:1 (30
  fields, snake_case, PK `trade_id__c`) to the new **`BT_Financial_Trades__dlm`**. Verified live: 9,657,982 rows,
  `MAX(trade_date__c)` 2026-10-26, 7,988,717 on CRM `001am…` accounts.
- **`Financial_Trades__dlm` now holds only the Streaming API trades** (88 rows, 2 accounts, latest 2026-08-27). So
  the three data graphs above now return only those trades, too.
- **Cockpits repointed** (branch `fix/trades-bt-dmo`): `_shared/src/data/tradingPulse.ts` (W5),
  `_shared/src/data/dataFreshness.ts` (Trades pill, cadence now `daily`), and the trades query in each cockpit's
  `personas/customer/full360DataReal.ts`. Field map: `TradeDate__c`→`trade_date__c`, `AccountID__c`→`account_id__c`,
  `TradeSide__c`→`trade_side__c`, `Total_Trade__c`→`total_trade__c`, `TradeStatus__c`→`trade_status__c`,
  `Currency__c`→`currency__c`, `InstrumentName__c`→`instrument_name__c`,
  `InstrumentIdentifier__c`→`instrument_identifier__c`, `Quantity__c`→`quantity__c`, `Price__c`→`price__c`.
  All four queries ran live, and Retail, Wealth and Commercial were built and deployed (388 components, 0 errors).
- **Semantic model `Trades`: repointed 2026-10-26.** The API won't repoint a data object in place (PATCH isn't
  allowed; PUT with a new `dataObjectName` fails with `UPDATE_ENTITY_API_NAME_ERROR … Updating API name on DIMENSION
  object field is not allowed`). So a new `BT_Financial_Trades` object (→ `BT_Financial_Trades__dlm`) was added, with
  relationship `BT_Financial_Trades_Account` (`ACCOUNT_ID` = `Account3.Account_Id4`) and calculated measures
  `Total_Trades_clc` and `BT_Financial_Trades_rowCount`. `Trade_Buys_mtc`, `Trade_Count_mtc` and `Trade_Sells_mtc` now
  read only `BT_Financial_Trades` + `Account3`. Still in the model and safe to delete: the old `Financial_Trades`
  object (no relationship, 88-row DMO) and `Total_Trade_Count_clc` (`COUNT([Financial_Trades].[OrderID])`). Delete
  the calculated measure first.
- **Volume:** from 2026-10-26 trade generation covers every account in `TRADE_GENERATION_CONFIG` (36,773 rows,
  previously 1–2 test accounts). The day jumped from ~3K to 667,051 rows. W5 shows that day at ~$8.6B each way
  versus ~$15–18M on earlier days. Live queries scan more as the table grows, so a retention window may be needed.
- **W5 bucketed by calendar week (2026-11-09, PR #166).** With daily accounts trading most days, the 56-day window
  has ~57 trade dates. The per-day query (oldest first, 20-row cap) stopped at 2026-10-04 while the latest trade was
  11-09. W5 now groups by `DATE_TRUNC('week', trade_date__c)` (9 rows), takes "as of" from the latest trade date and
  scopes net sellers to the same week. Verified live in ReactWealth: the 10-12 week equals the Data Cloud query.
- **Backfills (migrations 009–011, 2026-11-09).** 009 deleted the 35,116 NULL-`ACCOUNT_ID` `TRD-` trades; 010 added
  2,505 trades on 2026-10-12 (501 weekly accounts); 011 added 3,055 trades each on 2026-06-29 and 07-01 (315 daily
  accounts). Zero copy, so Data Cloud saw them at once (6,616,260 rows, 0 NULL accounts). 10-12 is inside W5's window;
  06-29 and 07-01 are not. Customer 360 lists each account's 10 latest trades, so none of the backfilled dates show
  there. Details: `Financial_Trades_Generation/README.md` (Migrations, Known data gaps).


Was: stream `BT_Financial_Trades` (INCREMENTAL on `TRADE_DATE`) last ran on 2026-10-01 and failed.
DLO `MAX(trade_date__c)` was 2026-09-01, and some account keys were `TRD-001…` placeholders.

Done (project `Financial_Trades_Generation`, `DATA_JEDAIS.FINS__PUBLIC.FINANCIAL_TRADES`):
- **TRD keys nulled** (migration `001`): 35,116 rows now have a NULL `ACCOUNT_ID`. The 5 `TRD-` configs are
  deactivated. `GENERATE_DAILY_TRADES` and `GENERATE_HISTORICAL_TRADES` read only `ACCOUNT_ID LIKE '001%'`.
  Migration `009` deleted those NULL rows on 2026-11-09 (its backup table `FINANCIAL_TRADES_TRD_BAK_20261109` was dropped the same day).
- **Dates stay `DATE`** (migration `002`). The stream registered the three date fields with format
  `MM/dd/yyyy HH:mm:ss.SSS zzz`. As `TIMESTAMP_TZ` the connector unloads them as strings that this format
  misreads, so 2025-01-01 landed as 0006-07-18. `DATE` columns unload natively and read correctly.
  The Connect API rejects format changes on an existing stream.
- One Full Refresh (DC Setup UI) reloaded the stream. Verified in the DLO: 8,984,809 rows, 2024-06-03 → 2026-10-23,
  0 `TRD-` keys and 35,116 NULL keys.

Nightly incremental (DC side):
- **The last nightly INCREMENTAL run succeeded** after the switch to `DATE`: `ImportRunStatus` SUCCESS at
  2026-10-24 06:01 UTC, 0 rows added. 0 was expected: `DAILY_TRADE_GENERATOR` runs at 03:10 ET (07:10 UTC), after
  the stream, so the 3,061 rows for 2026-10-24 were written after it ran. The DLO stays at 2026-10-23 until the next run.
- Each day's trades therefore land the next night (one-day lag).
- ❌ **The 2026-10-25 06:00 UTC run failed** (checked 08:48 UTC). `DataStream`: `ImportRunStatus` FAILURE,
  `LastRefreshDate` still 2026-10-24 06:01, 0 rows added, no error code in `LastDataChangeStatusErrorCode` or
  `ExternalStreamErrorCode` (the reason is only in the stream's Refresh History in DC Setup). The DLO is unchanged:
  8,984,809 rows, `MAX(trade_date__c)` 2026-10-23. Snowflake is fine: 8,990,931 rows, 3,061 each for 10-24 and 10-25.
  The only success since the `DATE` switch added 0 rows, so a run with new rows has not yet succeeded.
- **Cause** (DC Setup → Refresh History): `ConnectorException … DateTimeParseException: Text '2026-10-23' could not be
  parsed at index 10`. The stream's incremental column is `TRADE_DATE` (`advancedAttributes.incrementalColumn`). The
  connector stores the column's last max value as the watermark and parses it as a date-time, so it expects a time
  after the 10-character date. A `DATE` column gives a bare date and the parse fails. `TIMESTAMP_TZ` parsed as a
  watermark but its values were misread (0006-07-18). The 10-24 run likely passed only because the Full Refresh left
  no `DATE`-typed watermark. So no column type works for both the values and the watermark.
- `FINANCIAL_TRADES.CREATED_AT` (`TIMESTAMP_NTZ`) would suit an incremental column, but `DataStreamPatchInputRepresentation`
  has no `advancedAttributes`, so an existing stream's incremental column can't be changed. Options: rebuild the stream
  on `CREATED_AT`, switch it to `TOTAL_REPLACE` (~9M rows a night), or run a Full Refresh by hand until then.
- If it fails again, the fallback is a rebuilt stream (correct date format or TOTAL_REPLACE). That stream feeds a
  data graph, prompt templates and a semantic model, so a rebuild needs a planned re-point.
- Rollback: `FINANCIAL_TRADES_BAK_20261024` (pre-001), `FINANCIAL_TRADES_BAK_20261024_TZ` (pre-002),
  `TRADE_GENERATION_CONFIG_BAK_20261024`.

App side: any trade widget (W5) anchors its window on `MAX(trade_date__c)`, not `CURRENT_DATE`, and W5 buckets by calendar week so the row cap can't truncate it. Read trades from `BT_Financial_Trades__dlm` (see the top of this section).

## 5. D&B business credit (`BT_DNB_Business_Credit`): ✅ generator v1.6 2026-10-24

Was: PAYDEX never fell below 55, days beyond terms topped out at 42, the Severe tier had only ~50 rows,
1A/2A ratings landed in High, and October held a duplicate account row.

Done (project `Snowflake_DnB_BusinessCredit`, SP `SP_GENERATE_DNB_BUSINESS_CREDIT` v1.6; all six months regenerated,
October 11,516 rows / 11,516 accounts):
- **Score directions are documented**, not renamed (AGENTS.md and column comments):
  - `failure_risk_score__c` and `delinquency_predictor_score__c`: higher = safer.
  - `composite_risk_score__c` (1–4): higher = riskier.
- **Late-payer tail.** About 2–10% of accounts per industry are chronic late payers, and the set holds steady
  through the year. October: 728 rows with PAYDEX < 50 (73 below 25, min 1).
- **Days beyond terms follows PAYDEX.** October: 728 rows at 30+ days, 160 at 90+, max 179.
- **Risk level blends** failure score, composite digit and PAYDEX:
  - October: 4,356 Low, 5,570 Moderate, 1,427 High, **163 Severe (1.4%)**.
  - No 1A–5A rating is Severe.
- **One row per account.** The duplicate October row was deleted, and the SP now dedupes anchors.
- **`MATCH_CONFIDENCE_CODE`** (1–10) is added and drives verification status:
  - 8–10 Verified (8,693).
  - 5–7 Probable (2,373).
  - 1–4 Unverified (450).
  - The column is mapped in DC as `match_confidence_code__c` (DLO and DMO). Rows before v1.6 read NULL.
- **Corporate families: no change needed.** `ultimate_parent_duns` is null exactly on standalone rows
  (family size 1). The earlier "946 rows" reading was wrong.

Still open:
- None. May–September were backfilled with v1.6 (`CALL SP_GENERATE_DNB_BUSINESS_CREDIT('2026-0M-01'::DATE)`,
  same accounts per month). In the DMO, every month has 0 null `match_confidence_code__c`, Severe 1.2–1.4%,
  ~720 rows with PAYDEX < 50 and days beyond terms up to ~180.

Owner gap: not a home-org gap. Cross-checked 2026-10-24 against `MASTER_ACCOUNTS.DATA_SOURCE`: of the
11,516 October rows, 10,815 are `Salesforce_Home` (all owned, all in CRM) and every home business account
(10,808) has a row. The other 701 are keyed to companion-org CRM records (InsuranceAFDC 167, FinsDC4 146,
FinsDC1 127, DCCDO1 89) and 172 web identities. They have no local owner and appear in no banker's book.
The generator could filter to `DATA_SOURCE = 'Salesforce_Home'` to stop producing them.

## 6. Plaid held-away (`BT_Plaid_Held_Away`): ✅ generator v2 + business 2026-10-24

Was: liabilities were stored as negative balances, Robo-Advisor rows carried `account_type = 'Brokerage'`,
the 20 institutions were uniform (~2.8K rows each), and each month redrew every customer's institutions and
account types (38,358 of 40,330 September→October pairs changed institution).

Done (project `Snowflake_Plaid_HeldAway`, SP `SP_GENERATE_PLAID_HELD_AWAY` v2; all six months May–October
regenerated; personal 55,247 rows / 25,381 accounts each):
- **Positive balances plus `BALANCE_CATEGORY`** (`asset` / `liability`). Credit Card, Mortgage and Auto Loan are
  `liability` (12,070 rows a month); the balance is the amount owed. 0 negative balances in every month.
  Net worth = `SUM(asset) − SUM(liability)`.
- **Account type follows institution type.** Robo-Advisor rows are `Managed Portfolio` or `IRA`; 0 are `Brokerage`.
  `institution_type` values are unchanged, so the Wealth cockpit filters still work.
- **Nulls are by design** and the column comments say so: `investment_risk_tier` is null unless the account type
  is Brokerage / Managed Portfolio / IRA / 401k / HSA, and `interest_rate_pct` is null unless Savings / Mortgage /
  Auto Loan / Credit Card. They stay NULL (no `N/A`: the rate column is numeric).
- **Weighted institutions.** October Brokerage: Fidelity 5,486, Schwab 4,652, Vanguard 4,259, E*TRADE 1,316,
  Robinhood 923. Bank: Chase 5,467 down to Ally 632. The type mix stayed close to before.
- **Stable from month to month.** Each customer keeps the same held-away accounts, institutions, account types,
  link dates, risk tiers and rates. September→October: 0 of 55,247 pairs changed institution or type, and balances
  moved by a median of 2%. Activity (`is_active`, about 4.4K inactive a month) and net flow still vary monthly.
- **`BALANCE_CATEGORY` mapped** as `balance_category__c`: 0 nulls in the DMO in every month.
- **Business held-away (added 2026-10-24).** Small Business and Commercial Banking anchors now get operating,
  treasury and credit accounts at other banks: `Business Checking`, `Business Savings`, `Money Market`,
  `Sweep Account` (Commercial only); `Line of Credit`, `Commercial Loan`, `Commercial Card` as liabilities.
  Institutions are banks (Chase 2,252 … Capital One 446 in October) or the new `Fintech` type (Mercury, Brex).
  Balances scale with `ANNUAL_REVENUE`, capped at $10M (Commercial sweep median $2.46M). All 5,616 business accounts
  are covered, with 11,296 rows a month. Business types are named apart from personal ones, so the Wealth and
  deposit-attrition readers are unaffected. This feeds a Commercial deposit-capture signal.
- Live in the DMO, every month: 66,543 rows (55,247 personal, unchanged, + 11,296 business), 16,412 liabilities
  (12,070 personal + 4,342 business), 0 null `balance_category__c`, 0 negative balances, 0 Robo `Brokerage` rows.
- Sanity: no future link or transaction dates; max balance $10M (the cap, Commercial sweep).
- Rollback: `PLAID_HELD_AWAY_BAK_20261024` (v1 state).

## 7. Financial transactions: key them to FinServ financial accounts: ✅ done 2026-10-22

**What was done** (Snowflake account `SFDC_DC_TECH_ARCH`, the `BT_Managed_Snowflake` source; the old
`GSB13421` Jedi account is gone):

- **The account master drives the generator.** `DATA_JEDAIS.FINS__PUBLIC.FINANCIAL_TRANSACTION_ACCOUNTS`
  now holds one `ACTIVE` row per open, classifiable FinServ account: 31,905 rows.
  - `ACCOUNTID` = FinServ Id, `SFACCOUNTID` = `FinServ__PrimaryOwner__c`, `CONTACTID` = PersonContactId,
    `ACCOUNTTYPE` = Personal/Business.
  - New columns: `ACCOUNT_NAME`, `FINANCIAL_ACCOUNT_TYPE`, `RECORD_TYPE`, `PRODUCT_KIND`, `BALANCE`,
    `INTEREST_RATE`, `OPEN_DATE`, `LOAN_END_DATE`, `CREDIT_LIMIT`, `SOURCE_OBJECT`, `LOADED_AT`.
  - Personal checking accounts carry `DIRECT_DEPOSIT_AMOUNT` (monthly, paid on the 1st and 15th);
    about 10% also carry a quarterly `BONUS_AMOUNT`.
  - The old `CC-123456789` / `BC-4421335` rows are kept with `ACTIVE = FALSE`.
  - To add accounts later, insert rows here; the next daily run picks them up.
- **History:** `FINANCIAL_TRANSACTIONS` was replaced with 1,663,795 rows, 2026-07-24 → 2026-10-22,
  following the rules below. Transaction ids start with `FS-`. `ACCOUNT_DAILY_BALANCE` was rebuilt.
- **Going forward:** `GENERATE_DAILY_TRANSACTIONS` (task `DAILY_TRANSACTION_GENERATOR`, 03:05 ET)
  now runs the same product-aware logic for one day, about 18K–34K rows/day.
  - Rows post 0–2 days after the transaction date. Each run settles `Pending` rows whose posting
    date has passed.
  - The `TRANSACTIONS_PER_ACCOUNT` argument is ignored; volume comes from each product's pattern.
- **DC:** `accountid__c` → `ssot__FinancialAccountID__c` (+ `KQ_`) is now mapped on the
  `Financial_Transactions_BT_Snow` mapping. 99.99% of rows join `ssot__FinancialAccount__dlm`.
- **Source:** `scripts/snowflake_transactions/` (`build_sp.sh` regenerates the procedure DDL).
- **Rollback:**
  - `FINANCIAL_TRANSACTIONS_BAK_20261022`, `FINANCIAL_TRANSACTION_ACCOUNTS_BAK_20261022` and
    `ACCOUNT_DAILY_BALANCE_BAK_20261022` are clones of the pre-change tables.
  - The old procedure is kept as `GENERATE_DAILY_TRANSACTIONS_BAK_20261022`.

The original handoff follows.

`ssot__FinancialAccountTransaction__dlm` gets its rows from Snowflake (`Financial_Transactions_BT_Snow`,
19,007 rows). Column roles:

- `sfaccountid` → `SFAccountID__c`: the Salesforce **Account** Id. This is mapped and correct.
- `ssot__FinancialAccountID__c` is **empty** on every row. It should hold the Salesforce
  **FinServ financial-account Id** (`a7kam…`, 18-char). That's the key the DMO
  `ssot__FinancialAccount__dlm.ssot__Id__c` uses.

What the source carries today (probed 2026-10-21):

| `accountid` prefix | Rows | Distinct values | Notes |
|---|---|---|---|
| `a7kam…` (local FinServ Id) | 6,593 | 2 | Correct form, but only 2 financial accounts |
| `BC-4421335` | 5,116 | 1 | Product number, not an Id |
| `CC-123456789` | 5,111 | 1 | Product number, not an Id |
| `a7kal…` (other org) | 2,187 | 8 | No owner, no local record |

All 19,007 rows belong to only **3 distinct Salesforce Accounts**, so coverage is the real gap.

**Where the Ids come from.** Use `FinServ__FinancialAccount__c`, not the standard `FinancialAccount`
object:

- FinServ has 32,150 records. The standard object is a 22,777-record mirror subset of it.
- FinServ Ids equal `ssot__FinancialAccount__dlm.ssot__Id__c` exactly, so a filled key joins with no
  lookup table.
- It's the object the cockpits read.

Land a reference table in Snowflake from this SOQL (Bulk API):

```sql
SELECT Id, Name, RecordType.DeveloperName, FinServ__PrimaryOwner__c,
       FinServ__PrimaryOwner__r.IsPersonAccount, FinServ__FinancialAccountType__c,
       FinServ__Status__c, FinServ__OpenDate__c, FinServ__CloseDate__c, FinServ__Balance__c
FROM FinServ__FinancialAccount__c
WHERE FinServ__Status__c = 'Open'
```

**Assignment rules** (every generated transaction):

1. **The owner must match.** The row's financial-account Id must have `FinServ__PrimaryOwner__c` =
   the row's `sfaccountid`, so the two keys always name the same customer. Use `IsPersonAccount` for
   personal vs business patterns.
2. **The product type must match.** Pick the account by its type, not at random:

   | Account (type / name) | Transactions |
   |---|---|
   | Checking (`Deposits`, name contains *Checking*), personal | payroll direct deposit (MCC 9961), card spend, utilities/phone/subscriptions, loan-payment debits |
   | Checking, business | ACH customer credits, vendor/business-services spend, payroll debits, lease, service fees |
   | Savings / Money Market / CD (`Deposits`) | monthly interest (MCC 9967), occasional transfers (none on CDs) |
   | `Loans` (mortgage, auto, personal, CRE, SBA, commercial) | one monthly payment credit (MCC 9980) |
   | `Credit Cards` / names with *Card*, *HELOC*, *Line of Credit* | card purchases or line draws, plus a monthly payment credit |
   | `Investments` | contributions, quarterly dividends, occasional distributions |

   Skip Treasury Management and Merchant Services records.
3. **The account must be open on the transaction date.** Only `Open` accounts qualify, with
   `FinServ__OpenDate__c` ≤ the transaction date.

Fixes:
1. Add (or repurpose) a financial-account Id column holding the FinServ Id of the account each
   transaction posted to, with `sfaccountid` = that account's `FinServ__PrimaryOwner__c`. Drop the
   `BC-`/`CC-` product numbers and the other-org `a7kal…` Ids.
2. Cover the population: all 31,916 open FinServ accounts, with transactions that fit each product.
   That means payroll and spend on checking, interest on savings, monthly payments on loans, and
   purchases and payments on cards and lines.
3. Seed the home-page signals: recent large inbound credits (bonus / tax refund), outbound
   wires to other banks, and fee spikes on business accounts.
4. DC side (not Snowflake): map that column → `ssot__FinancialAccountID__c` (+ `KQ_FinancialAccountID__c`)
   in the `Financial_Transactions_BT_Snow` → DMO mapping. Today nothing feeds it.

**Adding accounts later (2026-11-05, cross-sell holdings).** Inserting rows into
`FINANCIAL_TRANSACTION_ACCOUNTS` makes the daily task cover them from its next run, but it only
writes *today*. Backfill their history from 2026-07-24 with `gen_core.generate` over just the new
rows, `COPY INTO FINANCIAL_TRANSACTIONS`, then rerun the `ACCOUNT_DAILY_BALANCE` rebuild. Done for
the 5,534 cross-sell cards and business accounts: 231,294 rows. Runbook step 7 in
`scripts/crosssell/README.md`.

## 8. Minor

- ✅ **Relationship graph `BT_Synth_Relationship_Graph`** (generator v2, 2026-10-24). Before: REFERRAL `confidence_pct` never
  reached 70, no edge was discovered after 2026-09-18, and some ids were 16-char hashes. Now:
  - The standing graph comes from a per-account identity seed, so it stays the same from week to week.
  - A per-week seed adds new REFERRAL and BUSINESS_OWNER edges, each dated on a day inside its week, starting
    2026-08-03.
  - REFERRAL confidence is 70 ± 25.
  - The audience is limited to `001…` Account Ids.
  - The MERGE now also deletes edges that are no longer generated. The old seed re-drew every month and nothing was
    deleted, so edges had piled up to ~137K rows. Backup: `SYNTH_RELATIONSHIP_GRAPH_BAK_20261024`.

  Live and in the DMO: 38,360 rows, all `001…` (SELF 32,161, REFERRAL 3,471, ADVISOR_BOOK 2,410, BUSINESS_OWNER 318).
  REFERRAL confidence runs 30–94.99 (1,146 rows ≥ 70). Edges discovered in October: 384 REFERRAL and 38 BUSINESS_OWNER;
  the latest is 2026-10-18. Weekly runs keep adding edges.
- ✅ **`Marketing_Engagements` October gap closed** (2026-10-24). The hourly Heroku worker
  (`Marketing_Engagement/feed.py`) now generates campaigns from `FIRST_MONTH = 2026-10-01` (Heroku v16, commit
  `80ea4269`): one Personal and one Business campaign a month, plus the "All" templates. October added 32,295 rows,
  so business touches are back.
- ✅ **`BT_Gong_Call_Sentiment.last_call_date__c`** (2026-10-24). After each MERGE, the generator fills a null
  `LAST_CALL_DATE` (a week with no calls) with the account's latest earlier call. An account with no call in its
  history gets a fixed hashed date before 2025-12-15. 1,344,919 nulls → 0; existing call dates are unchanged; every
  value is before `PROFILE_WEEK`. Latest week in the DMO: 36,940 of 36,940 filled, median 32 days ago. Backup:
  `GONG_CALL_SENTIMENT_BAK_20261024`.
- ✅ **Business offers: `BT_Offer_Eligibility`** (2026-10-24, commit `e9b7360c`). The Databricks model
  `Offer_Eligibility_Model__dlm` stays as is. It covers only 25,431 person-account MDM ids, joined on `MDM_ID__c` =
  `ssot__Account__dlm.External_ID_c__c`, and its only business code is `BIZ-CHK`. A new Snowflake table,
  `OFFER_ELIGIBILITY` (project `Snowflake_Offer_Eligibility/`), scores every BUSINESS account by `account_id`
  against 4 treasury codes (`BIZ-TM-ACH/RDC/PP/SWP`) and 5 lending codes (`BIZ-LOC/TL/EQF/CRE/SBA`):
  - Eligibility uses revenue, industry and D&B credit.
  - It is rebuilt monthly by `TASK_MONTHLY_OFFER_ELIGIBILITY` (1st, 08:00 UTC).
  - It reaches Data Cloud as `BT_Offer_Eligibility__dlm` (zero-copy, `BT_Managed_Snowflake`).
  - `offerModel.ts` and `commercialWhoToCall.ts` union it with the model.

  First run: 204,192 rows; 11,026 of 11,344 accounts have at least one eligible offer.

## 9. Market feeds and the relationship graph: realism (fixed 2026-10-24)

- ✅ **Moody's outlook (`BT_Moodys_Market_Context`)**, commit `2899a769`. Outlooks now move: 10% per 180-day slot,
  and 50% for owners with fewer than 500 business accounts, so small books get moves too. Today's snapshot is
  regenerated. Live, over the last 90 days:
  - Allen: 162 moves to Negative/Watch, 233 back to Stable.
  - Jose: 153 moves to Negative/Watch, 209 back to Stable.
  - The 17 other owners: 14 moves to Negative/Watch, 16 back to Stable.

  C2 rows now sort by most recent change (`51504d1a`).
  - ✅ **History rewritten** (2026-10-24): 249,427 rows, 2026-03-01..10-23, outlook columns only. 0 day-to-day jumps
    now disagree with the change date. Backup: `MOODYS_MARKET_CONTEXT_BAK_20261024C`. Patch tables dropped.
  - Procedure restored to `EXECUTE AS OWNER` in repo and live.
- ✅ **MSCI ESG ratings (`BT_MSCI_ESG`)**, commit `adae03f6`. Each month carries over from the last: about 90% of
  accounts hold their rating, 10% move one notch and 1% move two. The score moves with the rating, and the flag
  always matches. May–Oct are regenerated: about 10% change per month, 0 moves over 2 notches, and every flag
  matches.
  - Kim's, Adam's, Justin's and Vince's books hold only 2–9 MSCI accounts each, so they mostly show no movers.
- ✅ **Business owners (`BT_Synth_Relationship_Graph`)**, commit `1ba1815e`. Retail persons with income ≥ $100K in
  Sarah's and Justin's books now own businesses in Allen's or Jose's books: 3% standing, plus 0.2% a week since
  2026-08-03. Live: Sarah has 111 owners and Justin 104, so W6 stays book-scoped. BUSINESS_OWNER edges went from
  318 to 536.
  - The four books are listed by hand (`_RETAIL_OWNER_BOOKS`, `_BUSINESS_BOOKS`), so reassigning a book means
    editing them. Owner ids come from the datashare Account table; if that share is lost, the retail-owner edges
    drop to zero without failing the run.
- ✅ **Financial stress (`BT_Claritas_Demographics`)**, commit `2950125c`. Business and Household anchors are now
  profiled as the principal's household. The Wealth strain rate went from 4% to 20%. High stress is now non-zero in
  every book: Justin 1,763 / Sarah 1,751 / Jose 743 / Allen 644 / Vince 148 / Adam 129 / Kim 117. Backup:
  `CLARITAS_DEMOGRAPHICS_BAK_20261024c`.
- ✅ **Fee spikes** (2026-10-24). Backfilled 3,597 fee rows into `FINANCIAL_TRANSACTIONS` and redeployed
  `GENERATE_DAILY_TRANSACTIONS` (`scripts/snowflake_transactions/`). The daily run keeps adding fee spells. Live C9
  fee spikes: Justin 297 / Sarah 240 / Allen 96 / Vince 14 / Adam 10 / Kim 7. Backup:
  `FINANCIAL_TRANSACTIONS_BAK_20261024b`.
  - Checked 2026-10-25: `DAILY_TRANSACTION_GENERATOR` SUCCEEDED (17,496 rows, 31,905 accounts). 150 fee rows for
    10-24 (68 NSF, 78 overdraft, 4 late), in line with 10-15 → 10-23 (103–188 a day), and all 150 are in the DMO.
    Live C9 vs the 10-24 baseline: Justin 297 (=) / Sarah 246 (+6) / Allen 95 (−1) / Vince 14 (=) / Adam 10 (=) /
    Kim 6 (−1) / Jose 529 households (+4). The 30-day window rolls, so small moves are expected.
  - Jose's book had none: it holds 5,071 FSC Households, and households can't own financial accounts (a required
    `FinServ__PrimaryOwner__c` lookup filter rejects them). The C9 reader now rolls up to households the FSC way:
    in book scope, member person accounts (`ssot__AccountContact__dlm` → `PersonContactId__c`) count toward
    their household (commit `48efc8bc`). Jose: 0 → 525 households with a spike. No CRM writes.
