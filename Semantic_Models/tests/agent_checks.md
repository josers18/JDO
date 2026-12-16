# Agent checks: Wealth_Household_Enrichment (2026-12-15, Tableau Next MCP analyze_data, targetEntityIdOrApiName set)

| Question | Generated query (troubleshootingInfo.query, abridged) | Verdict |
|---|---|---|
| What is the current ESG score for business customers? | `DIMENSIONS Account_Segment_clc MEASURES Latest_Esg_Score_Overall_clc WHERE Account_Segment_clc = 'Business'` -> 5.97 | PASS. Latest measure and Segment filter; the Is Latest flag is built into the measure, so no separate filter. 5.97 matches SQL. |
| How has total held-away balance trended over the last 6 months? | `DIMENSIONS DATE_TRUNC('fiscal_month', PlaidHeldAway_Profile_Month) MEASURES SUM(PlaidHeldAway.PlaidHeldAway_Balance_Usd)`, last 6 fiscal months | PASS. Raw (All Snapshots) measure, monthly series 26.7B to 27.9B. |
| What is the CoreLogic property value for households? | `DIMENSIONS Household.Household_Name MEASURES Latest_Estimated_Property_Value_clc` (no segment filter) | CONCERN. Expected a no-data or persons-only answer. The agent summed members' (person) property values per household name and presented them as household values (max over $1.2B). It did not say CoreLogic is Person only. The BP line is present but was not applied. |
| Which household has the most members with MoneyGuidePro plans? | `DIMENSIONS Household.Household_Name MEASURES COUNT(DISTINCT CASE WHEN Account.Is_Person_Account='true' AND MoneyGuidePro_Is_Latest_clc THEN Account.Account_Id END)`, DENSE_RANK = 1 | CONCERN (was PASS, corrected in fix round 1). "Johnson Household, 552 members" is a surname bucket: Household_Name is not unique (111 households share it). Fixed by unhiding Household_Id; see round 2 below. |

First call of question 4 timed out once; the retry succeeded. Question 3's first response was 132 KB (one row per household).

## Fix round 1 (Household_Id unhidden, person-only and household-name rules added to the builder; model re-applied)

| Question | Generated query | Verdict |
|---|---|---|
| What is the CoreLogic property value for households? | No query. Answer: "CoreLogic property value is only available for Person accounts. For households, there is no CoreLogic property value." | PASS. Persons-only / no household value; no per-household sums. |
| Which household has the most members with MoneyGuidePro plans? | `DIMENSIONS Household.Household_Id, Household.Household_Name MEASURES COUNT(DISTINCT CASE WHEN MoneyGuidePro_Is_Latest_clc THEN Account.Account_Id END)`, DENSE_RANK = 1, then `Household Id IS NOT NULL` | CONCERN (residual). The grain is now Household_Id (fixed). The answer is still wrong ("no household stands out; only one account has a plan"): the agent ranks before dropping the NULL household bucket (accounts with no household), so rank 1 is the NULL bucket and is filtered out. Agent query shape, not a model defect; the model returns correct per-household counts (household_member_counts matches SQL). |

# Agent checks: Risk_Credit_Enrichment (2026-12-15, Tableau Next MCP analyze_data, targetEntityIdOrApiName set)

| Question | Generated query (troubleshootingInfo.query, abridged) | Verdict |
|---|---|---|
| Which accounts currently have sanctions hits? | `DIMENSIONS Account_Name, Is_Person_Account, postal codes, WorldCheck_Last_Screened_At MEASURES COUNT(Account_Name) WHERE WorldCheck_Is_Latest_clc = TRUE AND WorldCheck_Sanctions_Hit = TRUE` | PASS. Latest flag plus sanctions filter returns the current hit accounts (179 per SQL). Used the flag and raw boolean instead of the Latest measure; same result. |
| What is the average Paydex for businesses? | `MEASURES Latest_Paydex_Score_clc WHERE Account_Segment_clc = 'Business'` -> 73.91 | PASS. Matches SQL (73.912). |
| How has Moody's market cap changed for Business accounts over time? | `DIMENSIONS DATE_TRUNC('fiscal_month', Moodys_Profile_Date) MEASURES AVG(Moodys_Market_Cap_Usd) WHERE Account_Segment_clc = 'Business'` | PASS. Raw (All Snapshots) measure for the trend, Business only, monthly series about 376M to 377.5M, stable. |

# Agent checks: Business_Firmographics_Signals (2026-12-15, Tableau Next MCP analyze_data, targetEntityIdOrApiName set)

| Question | Generated query (troubleshootingInfo.query, abridged) | Verdict |
|---|---|---|
| What is the current traction score for Business accounts? | `MEASURES Latest_Traction_Score_clc WHERE Account_Segment_clc = 'Business'` -> 37.57 | PASS. Latest measure plus Business segment filter; value checked against SQL. |
| Which companies had job-change events last quarter? | `DIMENSIONS Account.Account_Name MEASURES UserGems_Count_clc WHERE DATE_TRUNC('fiscal_quarter', UserGems.UserGems_Event_Date) = previous fiscal quarter` -> 920 business accounts | PASS. Event count measure and Event Date filter, no latest flag. Interpreted "last quarter" as the previous fiscal quarter (stated). Result is 81 KB, one row per account. |
| How has intent score trended for our top accounts? | `DIMENSIONS Account_Name, Demandbase_Profile_Week MEASURES AVG(Demandbase_Intent_Score)`, Business segment; top 10 by weighted average intent, then weekly series | PASS (defined rule). The agent did not ask; it answered with an explicit rule ("top accounts = the 10 business accounts with the highest weighted average intent score") stated in the explanation and used raw AVG. The answer text itself does not name the rule beyond "top 10 ... ranked by overall weighted average intent score". |

# Agent checks: Engagement_Offers_Enrichment (2026-12-15, Tableau Next MCP analyze_data, targetEntityIdOrApiName set)

First call of each question failed with "Null utterance" because the argument was misnamed (`utterance` is required); the corrected calls succeeded.

| Question | Generated query (troubleshootingInfo.query, abridged) | Verdict |
|---|---|---|
| What is the average customer talk ratio by segment? | `DIMENSIONS Account_Segment_clc MEASURES AVG(Gong.Gong_Customer_Talk_Ratio_Pct)` -> Business 14.23, Household 4.17, Person 8.92, Unclassified 0, No CRM Account 0 | PASS. Raw AVG wrapped correctly, no latest calc. Values equal SQL exactly. The zeros for Unclassified and No CRM Account are in the data (SQL also returns 0). |
| Which accounts have the highest conversion probability for offers right now? | `DIMENSIONS Account.Account_Name MEASURES AVG(Offers.Offers_Conversion_Probability) WHERE Account_Name IS NOT NULL ORDER BY ... DESC LIMIT 10` -> Maldonado-Johnson Corp 28.28, Jennifer Q Griffin 28.20, Johnson-Harris Enterprises 27.82 | CONCERN (acceptable). The agent used the current-offers object (Offers, one snapshot, so "right now" is correct) and not the history object. The answer is per account but is the average over each account's ~12 ranked offers, not its best offer (rank 1 / highest single probability), and "Account Name" is not unique. The agent stated "average current offer conversion probability" in its explanation. Rank 1 guidance is in the Offers object description only. |

Fix round 1 re-run (best-offer and Account Name guidance):

| Question | Generated query (abridged) | Verdict |
|---|---|---|
| Which accounts have the highest conversion probability for offers right now? | `DIMENSIONS Account_Name, Offers_Action_Code, Offers_Product_Family, Offers_Recommended_Channels MEASURES AVG(Offers_Conversion_Probability) WHERE Account_Name IS NOT NULL ORDER BY ... DESC LIMIT 10` -> Colleen D Garcia 48.24 (CRC-ACQ), Cohen-Myers Enterprises 47.83 (BIZ-CHK), Natalie M Ochoa 46.60 ... | IMPROVED, RESIDUAL. The agent now groups by account and action code, so each row is a single offer's probability rather than a mean across ~12 offers (top values 46.5 to 48.2 against 28.3 before): effectively the highest single offers. It still wraps the measure in AVG (its explanation says "highest average offer conversion probability"), does not filter Recommended Action Rank = 1, still groups by Account Name (not Account Id, which is hidden), and an account can appear more than once in principle. Residual, model not changed again (Ruling 10). |

# Agent checks: existing-model extensions (Task 9, 2026-12-15, written by the implementer; no live Analytics agent run)

Each question is one the new description or BP text is meant to improve. The expected behavior is what the extension text instructs. Run it through `analyze_data` on the `_Enriched` model and on the base to compare; the base-vs-extension row comparison of `tests/baseline.json` queries was run live (all match, see task-9-report.md).

| Model | Question | Expected behavior from the added text |
|---|---|---|
| Financial_Accounts_Enriched | What is the current total deposit balance? | Filters Deposits to the latest Snapshot Date (BP and field text) instead of summing balances across all snapshots. |
| Transactions_Enriched | How much did customers spend last month? | Uses Debit only and Transaction Amount (positive USD); Credit is income (BP lines kept from the base plus the sign note). |
| Trades_Enriched | What was the total trade value by instrument for confirmed trades? | Filters Trade Status = Confirmed and groups by Currency before adding (USD, GBP, EUR). |
| Web_Engagements_Enriched | How many web sessions led to a submitted application? | Counts distinct Session Id with Application Status in (submit_app, Submitted); notes anonymous visitors are not tied to accounts. |
| CSAT_NPS_Model_Enriched | Which accounts have the lowest average CSAT? | Averages CSAT_SCORE (0 to 100, higher is better), orders ascending, groups by Account Id rather than the non-unique Account Name. |

## Fix round 1 (existing-model extensions, re-applied after wording changes; Tableau Next MCP analyze_data, targetEntityIdOrApiName set)

| Model | Question | Generated query (abridged) | Verdict |
|---|---|---|---|
| Financial_Accounts_Enriched | What is the current total deposit balance? | `MEASURES AVG(Deposits.current_balance)`, no filters -> 222,968.59 | RESIDUAL FAIL. Still an average with no latest-snapshot filter, labeled as a total (its explanation even says "sum ... at the latest snapshot date"). Descriptions and BP now state: total = SUM at the latest snapshot only; average = AVG; never add across snapshots. The agent picks the field default (Current Balance maps to Average in its summary). Model not changed again. |
| Trades_Enriched | What was the total trade value by instrument for confirmed trades? | `DIMENSIONS INSTRUMENT_NAME, CURRENCY MEASURES SUM(TOTAL_TRADE) WHERE TRADE_STATUS = 'Confirmed'` | PASS. Groups by currency; the mixed-currency fix worked. |

Fix round 1 baseline method (2026-12-15): the three Trades baseline questions, whose original rows came from an unordered LIMIT 20 on a 7M-row table, were re-compared as full result sets without LIMIT, Trades vs Trades_Enriched, sorted before comparing. Account_Description3 x BT_Financial_Trades_rowCount: 7019 rows, identical. Account_Id4 x Total_Trades_clc: 37027 rows, identical. Account_Name3 x BT_Financial_Trades_rowCount: 29060 rows, identical. tests/baseline.json is unchanged; no test was added.

## Balance fix (Financial_Accounts_Enriched, 2026-12-15; extension adds latest-snapshot calc measures; Tableau Next MCP analyze_data)

SDM vs SQL: `Total_Current_Deposit_Balance_clc` via SEMANTIC_VIEW = 4,732,857,028.34 (12.7 s); SQL (latest snapshot per account_number, SUM current_balance) = 4,732,857,028.34 (exact). `Total_Current_Loan_Balance_clc` = 17,757,131,046.49 (1.9 s); SQL over Loans by loan_id = 17,757,131,046.49 (exact).

| Question | Generated query (abridged) | Verdict |
|---|---|---|
| What is the current total deposit balance? | `MEASURES Total_Current_Deposit_Balance_clc` -> 4,732,857,028.34 | PASS. Picks the new total measure (previously AVG 222,969). |
| What is the average deposit balance per account? | `DIMENSIONS account_number2 MEASURES AVG/SUM/COUNT(current_balance) WHERE Deposits_Is_Latest_clc = TRUE`, then sum/count -> 213,355 | PASS. Average measure with the latest-snapshot filter; 4.7329B / 22,183 accounts = 213,355. |

Average measure (added later the same day): `Average_Current_Deposit_Balance_clc` = AVG at each account's latest snapshot. SEMANTIC_VIEW = 213,355.14 (4.0 s); SQL over Deposits__dlm, latest snapshot per account_number__c = 213,355.138 over 22,183 accounts (match). Named `Financial_Accounts_Enriched`, the agent picks the new measure and answers 213,355.14. With no model named, the average question still gets the "Multiple data sources closely match" prompt (Enriched vs base, twice), even with `agentEnabled=false` on the base. Model selection is not fixed by the measure. Relabeling the extension "Financial Account Balances" with a balance-first description (applied, verify ok) did not fix it either: the prompt now lists "Financial Account Balances" vs "Financial Accounts", twice. The total question still resolves to the extension (4,732,857,028.34).

## agentEnabled on Trades, Web and CSAT extensions (2026-12-15; no model named)

`agentEnabled=true` set on `Trades_Enriched`, `Web_Engagements_Enriched` and `CSAT_NPS_Model_Enriched` via a spec override (`existing/<Base>.json` `"agentEnabled": true`); bases stay `false` and match their backups.

| Question | Model picked | Verdict |
|---|---|---|
| What was the total trade value by instrument for confirmed trades? | `Trades_Enriched` | PASS. Filters Confirmed, groups by instrument and currency. |
| How many web sessions led to a submitted application? | `Marketing_Intelligence_Base_Semantic_Model_00Dam00000Uo32q` | FAIL (wrong model). Answers 314,048 by counting sessions without requiring a submission; the extension answered 12 when named. |
| Which accounts have the lowest average CSAT? | none: "Multiple data sources closely match" (`CSAT_NPS_Model_Extended_9fe`, `CSAT_NPS_Model`, `CSAT_NPS_Model_Enriched`) | PROMPT. The base is listed although its `agentEnabled` is false, so the flag does not gate candidacy. |
