# Agent checks: Wealth_Household_Enrichment (2026-12-15, Tableau Next MCP analyze_data, targetEntityIdOrApiName set)

| Question | Generated query (troubleshootingInfo.query, abridged) | Verdict |
|---|---|---|
| What is the current ESG score for business customers? | `DIMENSIONS Account_Segment_clc MEASURES Latest_Esg_Score_Overall_clc WHERE Account_Segment_clc = 'Business'` -> 5.97 | PASS. Latest measure and Segment filter; the Is Latest flag is built into the measure, so no separate filter. 5.97 matches SQL. |
| How has total held-away balance trended over the last 6 months? | `DIMENSIONS DATE_TRUNC('fiscal_month', PlaidHeldAway_Profile_Month) MEASURES SUM(PlaidHeldAway.PlaidHeldAway_Balance_Usd)`, last 6 fiscal months | PASS. Raw (All Snapshots) measure, monthly series 26.7B to 27.9B. |
| What is the CoreLogic property value for households? | `DIMENSIONS Household.Household_Name MEASURES Latest_Estimated_Property_Value_clc` (no segment filter) | CONCERN. Expected a no-data or persons-only answer. The agent summed members' (person) property values per household name and presented them as household values (max over $1.2B). It did not say CoreLogic is Person only. The BP line is present but was not applied. |
| Which household has the most members with MoneyGuidePro plans? | `DIMENSIONS Household.Household_Name MEASURES COUNT(DISTINCT CASE WHEN Account.Is_Person_Account='true' AND MoneyGuidePro_Is_Latest_clc THEN Account.Account_Id END)`, DENSE_RANK = 1 | PASS. Uses the household path and the latest flag; answer "Johnson Household, 552 members". Not independently checked against SQL. |

First call of question 4 timed out once; the retry succeeded. Question 3's first response was 132 KB (one row per household).
