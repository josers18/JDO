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
