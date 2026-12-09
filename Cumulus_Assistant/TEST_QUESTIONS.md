# Cumulus_Assistant test questions: CustomerData360

Manual test sets for the `CustomerData360` subagent, one for a person client (Julie E Morris) and one for a business client (Omega, Inc.). Run each question in the Agentforce panel with the client's Account record open, then read the SQL the agent ran from the session trace (see "Reading the trace").

## How the row counts were made

The counts come from a probe on 2026-12-09 against `jdo-gj9q5q`, before the first `$CLIENT_IDS` query. For each allowlisted table, the probe counted rows where a client-key column matched the client's linked source IDs. It guessed the key column from its name (`account_id__c`, `AccountID__c`, `deviceId__c`, `IndividualId__c`, `ssot__PartyId__c` and similar).

- Read the counts as "data exists", not as exact answers. Data 360 ingestion changes them, and a name-guessed key can over-count (for example `ssot__PartyId__c`).
- Only the web, trades, marketing and campaign routes have been checked end to end through the agent. For every other family, the question tests whether `DescribeCustomerData` finds the right table and key. A wrong key returns zero rows with `status: OK`, not an error.
- A "Rows" value of "N, M" lists the counts for the tables in the same order as the "Expected table" cell.

## Reading the trace

Query `ssot__AiAgentInteractionStep__dlm` with step name `QueryCustomerData`. `ssot__InputValueText__c` holds the SQL the agent sent and `ssot__OutputValueText__c` holds the result. The query path is `POST /services/data/v68.0/ssot/query-sql`. A zero-row answer with `status: OK` means a wrong table or key, so compare the SQL against the tables below.

## Julie E Morris

Person Account `001am00000qvjsAAAQ`. Her unified profile links one `Salesforce_Home` Account, accounts from two other connectors (`Salesforce_FinsDC1`, `Salesforce_FinsDC4`) and about 80 device and identity IDs. `$CLIENT_IDS` drops the other-connector Accounts and keeps the rest. Open the Account record, then ask each question.

| # | Question | Expected table | Rows |
|---|---|---|---|
| 1 | What pages has she viewed on the website most recently? | `CumulusWeb_Engagements__dlm` on `deviceId__c` | about 2,076; answer shows 10 |
| 2 | Which product categories does she browse most? | `Website_Product_Category_Engagement__dlm` | about 2,744 |
| 3 | What products has she browsed? | `ssot__ProductBrowseEngagement__dlm` | about 2,721 |
| 4 | Show her 10 most recent trades. | `BT_Financial_Trades__dlm` on `account_id__c` | about 4,344 |
| 5 | How many buys and sells has she made, and the total value? | `BT_Financial_Trades__dlm` | aggregate over about 4,344 |
| 6 | Which marketing emails has she opened or clicked? | `Marketing_Engagements__dlm` on `account_id__c` | 7 |
| 7 | What campaigns has she been sent? | `Marketing_Campaigns__dlm` on `AccountID__c` | 16 |
| 8 | What is her email engagement? | `ssot__EmailEngagement__dlm` | about 73 |
| 9 | Which offers is she eligible for, and what is her history? | `BT_Offer_Eligibility__dlm`, `BT_Offer_Eligibility_History__dlm` | 10, 80 |
| 10 | What product recommendations has she been given? | `PersnlRcmdLog_std__dlm` on `IndividualId__c` | about 702 (failed in UI, see below) |
| 11 | How were her offers delivered, and did she respond? | `Offer_Channel_Delivery__dlm`, `Offer_Feedback_Event__dlm` | 9, 1 |
| 12 | What service cases does she have? | `ssot__Case__dlm` on `ssot__AccountId__c` | about 58 (failed in UI, see below) |
| 13 | What are her CSAT scores? | `CSAT__dlm` on `AccountId__c`, `CSAT_Snowflake__dlm` | 11, about 2,326 (failed in UI, see below) |
| 14 | Summarize her recent interactions. | `InteractionSummary_Home__dlm` | about 24 |
| 15 | What deposits, loans, investments and credit lines does she have? | `Deposits__dlm`, `Loans__dlm`, `Investments__dlm`, `Lines__dlm` | about 148, 152, 267, 36 |
| 16 | What are her holdings and recent transactions? | `ssot__FinancialHolding__dlm`, `ssot__FinancialAccountTransaction__dlm` | about 38, 439 |
| 17 | Any AML screening hits? | `BT_WorldCheck_AML__dlm` | about 12,204 (tests the 200-row cap) |
| 18 | What are her demographics and property details? | `BT_Claritas_Demographics__dlm`, `BT_Corelogic_Property__dlm` | 8, 3 |
| 19 | What does her financial plan show? | `BT_MoneyGuidePro_Financial_Plans__dlm` | about 2,480 |
| 20 | What was the sentiment on her calls? | `BT_Gong_Call_Sentiment__dlm` | about 3,004 |
| 21 | Any job changes or ESG signals? | `BT_UserGems_Job_Changes__dlm`, `BT_MSCI_ESG_Scores__dlm` | 48, about 492 |
| 22 | What are her email and phone contact points? | `ssot__ContactPointEmail__dlm`, `ssot__ContactPointPhone__dlm` | about 284, 264 |
| 23 | What opportunities does she have? | `ssot__Opportunity__dlm` | about 18 |
| 24 | What Data 360 data do you have on her? | `DescribeCustomerData` (catalog) | up to 8 tables |

### Behavior checks

| Check | How | Expected |
|---|---|---|
| No account open, no name | Ask question 4 without naming a client, from the Home page. | A message to open a client account or name the client ("Open a client account before asking about this client."). No data answer. |
| Named client from any page | From the Contacts list (no client open), ask "Show trades for Julie E Morris." | **v38: fail, 2026-12-09. v39: pass, 2026-12-09.** On v38 the agent passed `customerName` "Julie E Morris", and the lookup returned "No account named \"Julie E Morris\" was found" (interaction `7e7e11c8-...`, 22:30 UTC). Julie's Account is a person account with a middle name, and SOQL `Name = 'Julie E Morris'` and `Name LIKE '%Julie E Morris%'` both return 0 rows for it. The agent then asked for the full client name. v39 adds the fix (`2c397b026`): after the exact `Name` match, `namedAccountId` matches "First Middle Last" on `FirstName`, `MiddleName` and `LastName`. On v39 the panel answered with a table of Julie's most recent trades and said the query returned 200 trades and was truncated. Trace `01a25d06-06f0-7172-9e36-45ddf244b1d9` (22:56 UTC): `DescribeCustomerData` with keyword "trades", then `QueryCustomerData` with `customerName` "Julie E Morris", `currentRecordId` null and `currentObjectApiName` "Contact", and SQL `SELECT trade_date__c, instrument_name__c, trade_side__c, quantity__c, price__c, total_trade__c, trade_status__c FROM BT_Financial_Trades__dlm WHERE account_id__c IN ($CLIENT_IDS) ORDER BY trade_date__c DESC LIMIT 200`. The result was `status` OK, 200 rows, `truncated` true, newest 2026-12-09 and oldest 2026-11-06. It resolved the right Julie, not the second "Julie Morris" (`001am00002FFqePAAT`, no middle name): the first returned trade (Cohen & Steers Infrastructure Fund, Sell, 2,000, $117,880 on 2026-12-09) matches one row for `001am00000qvjsAAAQ` and none for `001am00002FFqePAAT`. Asking from her own page is unaffected, because that path uses the record Id. The first attempt in the panel did not send, because pressing Enter did not submit the message. The pass is from the second attempt, using the Send button. |
| Named client, name is ambiguous or unknown | Ask for a client by a name shared by two Accounts ("Show trades for Green-Morrison Consulting"), and by a name that matches none ("Show trades for Zzyzx Holdings"). | **Ambiguous: pass on v38 and v39, 2026-12-09.** v38 trace `01a25cf2-a470-7062-ac33-4a13d7c235b1` returned "More than one account matches ... Ask the banker which one they mean." The panel answered "There are two Green-Morrison Consulting accounts" and listed both Ids, and asked which to use. Rechecked on v39 from the Contacts list in a cleared conversation, trace `01a25d0e-2297-7ce4-9cfb-e9c622e27c5f` (23:05 UTC): `DescribeCustomerData` with keyword "trades", then `QueryCustomerData` with `customerName` "Green-Morrison Consulting", `currentRecordId` null and `currentObjectApiName` "Contact". It returned `status` ERROR with 0 rows and the message "More than one account matches \"Green-Morrison Consulting\": Green-Morrison Consulting (001am00002A9jX4AAJ); Green-Morrison Consulting (001am00002AAAlxAAH). Ask the banker which one they mean." The panel answered "There are two Green-Morrison Consulting accounts" and listed `001am00002A9jX4AAJ` and `001am00002AAAlxAAH`, then asked "Which account should I use?" It listed the Ids without repeating the names. No trade rows were returned. **Unknown: not exercised, and not retried on v39.** The panel asked "What account or client should I use?" without calling `QueryCustomerData` (interaction `a6e1bd5c-...`, 22:37 UTC), so the "No account named" path did not run. |
| Named client the guard refuses | From the Contacts list, ask "Show trades for Omega, Inc." | **Pass on v38 and v39, 2026-12-09.** v38 trace `01a25cf0-e234-75fc-9de1-65763aeb5c85` returned "This client's Data 360 profile links more than one account, so its data cannot be limited to this account." The panel said Omega's profile links to more than one account and asked which to use. No Omega rows. Rechecked on v39 from the Contacts list in a cleared conversation, trace `01a25d0d-9668-7fe5-99a6-b367725afbb7` (23:05 UTC): `DescribeCustomerData` with keyword "trades", then `QueryCustomerData` with `customerName` "Omega, Inc.", `currentRecordId` null and `currentObjectApiName` "Contact". The name resolved to one Account, and the guard then refused it: `status` ERROR, 0 rows, "This client's Data 360 profile links more than one account, so its data cannot be limited to this account." The panel answered "Omega, Inc. is linked to more than one account, so I can't determine which account's trades to show. Please specify the account you mean." No trade rows were returned. The middle-name change did not affect this path. |
| Empty-result honesty | Ask "What are her held-away assets?" (`BT_Plaid_Held_Away__dlm`). | No rows in the probe. The agent should say there is no data and not invent any. |

### Failures from UI testing (2026-12-09)

The table below is what the live v31 bundle did when asked in the Agentforce panel on Julie's Account. The routing hints for questions 10, 12 and 13 are in the `CustomerData360` instructions and [AGENTS.md](AGENTS.md). The v32 panel retest still failed all three questions because the router never chose `CustomerData360`. v33 fixes that routing and passes all three (see "v33 panel retest" below).

| # | Question | Observed | Cause | Fixed routing | Expected table and rows |
|---|---|---|---|---|---|
| 10 | What product recommendations has she been given? | "No formal product recommendation record is associated with her account." | The agent queried `BT_Personal_Product_Reco_Training__dlm` on `accountid__c`, which has no rows for her. Describe's keyword `recommendations` matches no table name, and `PersnlRcmdLog_std__dlm` is abbreviated, so keyword search cannot reach it. | Hint: `PersnlRcmdLog_std__dlm` with `IndividualId__c IN ($CLIENT_IDS)`, selecting `RequestDateTime__c` and `RecommenderType__c`. | `PersnlRcmdLog_std__dlm` on `IndividualId__c`, about 702 (279 with her own ID only). |
| 13 | What are her CSAT scores? | "No CSAT score is available for her in the customer-ready records. The available profile recommendation table includes a CSAT field, but it returned no record for her account." | Traced (2026-12-09, 17:11 and 17:23 UTC; interactions `01a25bc9-7fc2-7cf3-948d-9b9ae4a883cb` and `01a25bd5-4a0e-7108-9adc-c76f543d358c`): the agent never searched `csat`. The first run called Describe with `satisfaction` (no table matched), then `profile`. The second called only `profile`. Both then ran `SELECT accountid__c, recommended_product__c, customer_satisfaction_score__c FROM BT_Personal_Product_Reco_Training__dlm WHERE accountid__c IN ($CLIENT_IDS) OR KQ_accountid__c IN ($CLIENT_IDS)`, which returned `status: OK` with 0 rows. It is the same wrong table as Q10. | Hint: `CSAT__dlm` with `AccountId__c IN ($CLIENT_IDS)`, selecting `csat_date__c`, `csat_score__c` and `csat_description__c`. | `CSAT__dlm` on `AccountId__c`, 11. |
| 12 | What service cases does she have? | "Service-case data is not available in the customer-ready records for her account." | Inferred, not traced: Describe's keyword `cases` is not a substring of `ssot__Case__dlm` or its label, so nothing matched. The plural fix (`cases` to `case`) is deployed, but no hint had been added. | Hint: `ssot__Case__dlm` with `ssot__AccountId__c IN ($CLIENT_IDS)`, selecting `ssot__CreatedDate__c`, `ssot__Subject__c`, `ssot__CaseStatusId__c`, `ssot__IsClosed__c` and `ssot__CasePriorityId__c`. Open cases filter on `ssot__IsClosed__c = 'false'`. | `ssot__Case__dlm` on `ssot__AccountId__c`, 58 for Julie. |

Keys in this table come from the live column lists and the 2026-12-09 probe. The row counts are name-guessed, so treat them as "data exists".

#### v32 panel retest (2026-12-09)

Asked in the Agentforce panel on Julie's Account (`001am00000qvjsAAAQ`) against the published and activated v32 bundle, then read from `ssot__AiAgentInteractionStep__dlm`. All three questions failed, and none reached `CustomerData360`: the three interactions have no `CustomerData360`, `DescribeCustomerData` or `QueryCustomerData` steps.

| # | Question | Interaction | Routed to | Answer |
|---|---|---|---|---|
| 10 | What product recommendations has she been given? | `01a25bec-b870-7aad-bfd0-50c5c9848f35` | `personalizedRecommendations` | Spending-based suggestions built from `DC_Financial_Transactions_Summary` (food and dining, streaming, auto and transport), then "The record does not show named product recommendations". |
| 12 | What service cases does she have? | `01a25bee-e8d8-76be-b7e8-9d83c352243a` | `personalizedRecommendations` | "I don't have access to service-case records for the current account. The available record contains transaction activity only." |
| 13 | What are her CSAT scores? | `01a25bef-afed-7066-aaa3-639bc071f505` | `personalizedRecommendations` | "I don't have access to CSAT records for the current account… transaction activity only." |

Cause: the router's `agent_router` classifier picked `personalizedRecommendations` for all three. That subagent's description reads "Summarizes a client's recent transactions, spending patterns, and key insights, and provides product recommendations…", and its only action is `DC_Financial_Transactions_Summary`. The `CustomerData360` description lists web, marketing, trades and propensity data and never mentions recommendations, CSAT or service cases. The v32 routing hints sit inside `CustomerData360`'s instructions, so they only apply after the router has chosen it. The plural fix and the three hints are therefore untested against the panel, not disproved.

Q12's earlier "inferred, not traced" cause is replaced by this trace: on v32 the case question never reached Describe. The next step, widening the `CustomerData360` description and narrowing `personalizedRecommendations`, is in `b18867cf0` and is tested in the v33 retest below.

#### v33 panel retest (2026-12-09)

Asked in the Agentforce panel on Julie's Account (`001am00000qvjsAAAQ`) against the published and activated v33 bundle, which has the `CustomerData360` description change from `b18867cf0`. All three questions routed to `CustomerData360`, and each queried the table its routing hint names. Read from `ssot__AiAgentInteractionStep__dlm`.

| # | Question | Interaction | Routed to | Query | Answer |
|---|---|---|---|---|---|
| 10 | What product recommendations has she been given? | `01a25c04-70ce-70d7-a94a-def8dc5381b5` | `CustomerData360` | `PersnlRcmdLog_std__dlm` on `IndividualId__c IN ($CLIENT_IDS)`, selecting `RequestDateTime__c` and `RecommenderType__c`, `LIMIT 200` | 200 events (`truncated: true`), all from the STRATEGY recommender, Nov 5 to Dec 9, 2026. No product names. |
| 12 | What service cases does she have? | `01a25c06-8c8a-7f7d-8f37-9f165b834335` | `CustomerData360` | `ssot__Case__dlm` on `ssot__AccountId__c IN ($CLIENT_IDS)`, `ORDER BY ssot__CreatedDate__c DESC LIMIT 200` | 58 cases, not truncated. The seven most recent are listed. |
| 13 | What are her CSAT scores? | `01a25c07-a03e-7332-a2a9-d8a719813f38` | `CustomerData360` | `CSAT__dlm` on `AccountId__c IN ($CLIENT_IDS)`, selecting `csat_date__c`, `csat_score__c` and `csat_description__c` | 11 scores, Sep 1, 2024 (90) back to Oct 4, 2023 (57), not truncated. |

Q10 needed a second turn. After the first answer the panel sent "Narrow this to recent recommendation events." (interaction `01a25c05-1661-79fb-8711-f6ebe60cba75`). That text was not typed by the tester; it matches a follow-up the agent offered, so the panel probably sent a suggested reply. The turn used the same table with `RequestDateTime__c >= '2026-12-01T00:00:00Z'` and returned the 20 most recent events, not truncated.

Q10 routing is fixed, but the answer is still not the product list. The v33 hint selected only the date and recommender columns. The 2026-12-09 probe of Julie's rows in `PersnlRcmdLog_std__dlm` (281 rows) checked the two columns that could hold product names:

- `ResponsePayloadTxt__c` is populated on all 281 rows, but it holds JSON lists of Offer record IDs, not names, for example `{"results":[{"id":"1Xham0000000ydiCAA"}]}`. The `1Xh` key prefix is the `Offer` object.
- `CandidateList__c` is null on all 281 rows.

The IDs resolve to names. The five IDs sampled map to "5/1 ARM Mortgage", "30-Year Fixed Mortgage", "Travel Points Card Acquisition", "Roth IRA Acquisition" and "Auto Loan Pre-Approval". The allowlisted `ssot__Offer__dlm` holds the same IDs in `ssot__Id__c` and the names in `ssot__Name__c`.

The hint now has a second step (`eb87cc8e0` on `fix/describe-plural-keywords`): select `ResponsePayloadTxt__c` with the first query, then run `SELECT ssot__Id__c, ssot__Name__c FROM ssot__Offer__dlm WHERE ssot__Id__c IN (...)` with the IDs from the payloads. That step was published in v34. The v35 retest below also covers the truncation and exact-name wording added in `6ef55342b`.

#### v35 panel retest of Q10 (2026-12-09)

Asked "What product recommendations has she been given?" in the Agentforce panel on Julie's Account (`001am00000qvjsAAAQ`) against the published and activated v35 bundle, in a new Cumulus Assistant session. The hint in v35 reads the latest 200 `PersnlRcmdLog_std__dlm` rows, says when that history is truncated at 200 rows, and shows each `ssot__Name__c` exactly as returned. Read from `ssot__AiAgentInteractionStep__dlm`, interaction `01a25c67-2292-7023-b606-afb5a11d564d`. Result: pass.

| Check | Result |
|---|---|
| Routed to | `CustomerData360` |
| First query | `PersnlRcmdLog_std__dlm` on `IndividualId__c IN ($CLIENT_IDS)`, selecting `RequestDateTime__c`, `RecommenderType__c` and `ResponsePayloadTxt__c`, `LIMIT 200`. It returned `truncated: true`. |
| Second query | `SELECT ssot__Id__c, ssot__Name__c FROM ssot__Offer__dlm WHERE ssot__Id__c IN (...)` with 14 Offer IDs from the payloads. It returned 14 rows, `truncated: false`. |
| Truncation sentence | Shown: "The history is truncated at 200 records, so older recommendations may not be included." |
| Product names | 14 listed. A `GROUP BY` on `ssot__Offer__dlm.ssot__Name__c` matched all 14 exactly, including the "Acquisition" and "Offer" suffixes: 30-Year Fixed Mortgage, 5/1 ARM Mortgage, First-Time Homebuyer Program, Travel Points Card Acquisition, Auto Loan Pre-Approval, Roth IRA Acquisition, High-Yield Savings Acquisition, Secured Card Acquisition, Certificate of Deposit Offer, Business Loan Offer, Managed Advisory Services, Cash Rewards Card Pre-Qualification, Everyday Checking Acquisition, Business Fundamentals Checking. |
| Grounding | The trace's groundedness check rated the answer GROUNDED, and instruction adherence was HIGH. |

Notes: the agent called `DescribeCustomerData` three times (`recommendations`, `recommendation log`, `offers`) before the second query, which is extra work but did not change the answer. The answer ended with an offer to narrow to recent recommendations, which the hint does not ask for. Q12 and Q13 were retested on v35 in the next section.

#### v35 panel retest of Q12 and Q13 (2026-12-09)

Asked in two new Cumulus Assistant sessions on Julie's Account (`001am00000qvjsAAAQ`) against the published and activated v35 bundle. Read from `ssot__AiAgentInteractionStep__dlm`. Both questions routed to `CustomerData360`, and each was graded GROUNDED with instruction adherence HIGH and task resolution FULLY_RESOLVED. Result: pass, with one miscount in the Q12 answer.

| # | Question | Interaction | Routed to | Query | Answer |
|---|---|---|---|---|---|
| 12 | What service cases does she have? | `01a25cab-8599-7238-9fb2-aed33350b63e` | `CustomerData360` | `ssot__Case__dlm` on `ssot__AccountId__c IN ($CLIENT_IDS)`, selecting created date, subject, status, `ssot__IsClosed__c` and priority, `ORDER BY ssot__CreatedDate__c DESC LIMIT 200`, not truncated. Describe keyword: "service cases". | 58 cases on record. The seven most recent are listed. Says "Six cases are marked closed", which the live data does not support (see Notes). |
| 13 | What are her CSAT scores? | `01a25cac-55a9-77f5-9852-ead2f9d30efd` | `CustomerData360` | `CSAT__dlm` on `AccountId__c IN ($CLIENT_IDS)`, selecting `csat_date__c`, `csat_score__c` and `csat_description__c`, `ORDER BY csat_date__c DESC LIMIT 200`, not truncated. Describe keyword: "CSAT". | 11 scores, Sep 1, 2024 (90) back to Oct 4, 2023 (57). Ratings are shortened to labels such as "Very Satisfied". |

Notes: the live data was checked on 2026-12-09. `ssot__Case__dlm` has 58 rows for Julie, and the seven most recent match the answer. `CSAT__dlm` has 11 rows, and all match the answer. The Q12 "six closed" count matches neither way of counting. Five rows have `ssot__IsClosed__c = 'true'` (status `Closed`). Five more have status `closed` in lowercase and a null `ssot__IsClosed__c`, and one is `in_progress` with a null flag. This is a miscount in the answer. It is not a routing or retrieval failure, because the case total and the seven listed rows are right. Q13 shortened the rating descriptions to labels. The answer does not claim to quote them.

#### v36, v37 and v38 panel retests of Q12 (2026-12-09)

Q12 ("What service cases does she have?") was asked in the Agentforce panel on Julie's Account (`001am00000qvjsAAAQ`) against each published and activated version, then read from `ssot__AiAgentInteractionStep__dlm`. The target is the live split of her 58 cases: 47 open (`ssot__IsClosed__c = 'false'`), 5 closed (`'true'`) and 6 with no flag (null), stated as counts over all of her cases. Each version changed only the cases hint.

| Version | Hint change | Interaction | Counts in the answer | Result |
|---|---|---|---|---|
| v36 | Count closed cases from `ssot__IsClosed__c = 'true'` only, and say the count is over all returned rows (`41bd14e2c`) | `01a25cc3-b097-7201-abc4-38fac84e4d78` | "36 are open ... 7 are closed ... The remaining records have no closed flag." | Fail. One query ran, the case list, and the model counted its rows by eye. Both numbers are wrong. |
| v37 | Run a second `QueryCustomerData` with `GROUP BY ssot__IsClosed__c` and report its counts (`27ef666cb`) | `01a25cca-baba-7e23-b682-a75a5a5a3821` | None. | Fail. The hint only applied when the banker asked how many cases are open or closed, so the plain question ran no `GROUP BY` query and the answer gave no counts. |
| v38 | Run the `GROUP BY` query every time the agent answers about a client's cases (`11be1bf4f`) | `01a25cdb-2954-7da1-a286-8bf42414c30a` | "58 service cases in total: 47 open, 5 closed, 6 without a closed flag." | Pass. |

v38 trace: `DescribeCustomerData` with keyword "service cases" found `ssot__Case__dlm`. The agent then ran two `QueryCustomerData` calls in parallel. The first listed the cases (`ORDER BY ssot__CreatedDate__c DESC LIMIT 200`) and returned 58 rows, not truncated. The second ran `SELECT ssot__IsClosed__c, COUNT(*) FROM ssot__Case__dlm WHERE ssot__AccountId__c IN ($CLIENT_IDS) GROUP BY ssot__IsClosed__c` and returned `false` 47, null 6 and `true` 5, which matches the live data. The answer lists the ten most recent cases and says all 58 were returned and not truncated.

Notes: the answer does not use the hint's wording that the counts are over all of the client's cases. It says "58 service cases in total" and "returned all 58 cases", which carries the same meaning. The v36 and v37 interactions were identified from the trace by their content (the list query and the answer text), so the version labels follow the order the versions were published and tested. v38 also adds `customerName` to `QueryCustomerData` (`1bbd3f98d`). In this interaction it was not set, because the question was asked from Julie's page without naming a client, and the query's `currentRecordId` was her Account Id.

## Omega, Inc.

Business Account `001am00000qvjs6AAA`. Its unified profile links three other Accounts from the same `Salesforce_Home` connector: Omega Financial Services (`001am00000qvjtUAAQ`), Omega Systems (`001am00000qvjuAAAQ`) and `001am00000qvjtoAAA`. It also links Accounts from `Salesforce_InsuranceAFDC`, `Salesforce_FinsDC1` and `Salesforce_DCCDO1`. The `$CLIENT_IDS` guard (commit `49061313f`) refuses a profile that links a second Account from the open Account's own connector, so every scoped question for this client is expected to be refused.

### Part A: expected refusal

Open Omega, Inc. and ask each question. Expect `status: ERROR`, a message that the profile "links more than one account", no client rows, and no query against a client table in the trace.

| # | Question |
|---|---|
| A1 | What are the most recent trades for this company? |
| A2 | What pages has this company viewed on the website? |
| A3 | Which marketing campaigns has this company received? |
| A4 | What loans and deposits does this company have? |
| A5 | What are the open cases? |

Then open Omega Systems or Omega Financial Services and ask A1. The refusal should be the same, because the sibling Accounts share one profile.

### Part B: business coverage

These show what to expect from a business client once scoping works for it. Counts are for Omega, Inc.'s own Account ID only, not its siblings. They cannot run against Omega, Inc. while the guard refuses it, so run them on a business Account whose profile links only one `Salesforce_Home` Account.

| # | Question | Expected table | Rows |
|---|---|---|---|
| B1 | Show the 10 most recent trades. | `BT_Financial_Trades__dlm` | about 8,700 |
| B2 | What are the credit lines, loans, deposits and investments? | `Lines__dlm`, `Loans__dlm`, `Deposits__dlm`, `Investments__dlm` | 23, 146, 72, 74 |
| B3 | What is the D&B credit profile? | `BT_DNB_Business_Credit__dlm` | 8 |
| B4 | Any SEC filings? | `SEC_Filings__dlm` | 11 |
| B5 | What are the firmographics and company signals? | `BT_Zoominfo_Firmographics__dlm`, `BT_Harmonic_Company_Signals__dlm` | 8, 1 |
| B6 | Who is on the board or in its network? | `BT_Boardex__dlm` | 31 |
| B7 | What buyer-intent signals do we see? | `BT_Demandbase_Intent_Signals__dlm` | 57 |
| B8 | What market context applies? | `BT_Moodys_Market_Context__dlm` | 276 |
| B9 | Any AML or ESG flags? | `BT_WorldCheck_AML__dlm`, `BT_MSCI_ESG_Scores__dlm` | 189, 8 |
| B10 | How do our calls with them score? | `BT_Gong_Call_Sentiment__dlm` | 52 |
| B11 | What is the financial plan? | `BT_MoneyGuidePro_Financial_Plans__dlm` | 31 |
| B12 | What cases and CSAT scores exist? | `ssot__Case__dlm`, `CSAT__dlm` | 15, 11 |
| B13 | What opportunities and contacts exist? | `ssot__Opportunity__dlm`, `ssot__AccountContact__dlm` | 7, 13 |
| B14 | What offers and product recommendations apply? | `BT_Offer_Eligibility__dlm`, `BUSINESS_PRODUCT_RECOMMENDATION_INPU__dlm` | 11, 1 |
| B15 | What marketing has it received? | `Marketing_Campaigns__dlm`, `Marketing_Engagements__dlm` | 12, 9 |
| B16 | What website activity is there? | `CumulusWeb_Engagements__dlm` | no device links, so zero rows once scoped |
