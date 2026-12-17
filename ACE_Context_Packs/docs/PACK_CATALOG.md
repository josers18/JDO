# Pack catalog

All packs: dataspace `default`, profile DMO `ssot__Individual__dlm`, parameter `account_id` unless noted. Status as of 2026-12-17: all Active. Account coverage is the distinct accounts that join to `ssot__Account__dlm` (checked live); "n/c" means not counted.

## Client segments

| Pack | Needs (limit) | Source DMOs | Coverage |
|---|---|---|---|
| `Wealth_Client_Context` | financialPlan (1), heldAwayAssets (10), demographics (1), propertyRecord (1), recentLifeEvents (5) | `BT_MoneyGuidePro_Financial_Plans`, `BT_Plaid_Held_Away`, `BT_Claritas_Demographics`, `BT_Corelogic_Property`, `ssot__PersonLifeEvent` | n/c |
| `Retail_Client_Context` | demographics, propertyRecord, heldAwayAssets (5), amlScreening, callSentiment, nextBestOffers (5), recentTrades (10), relatedParties (10) | `BT_Claritas_Demographics`, `BT_Corelogic_Property`, `BT_Plaid_Held_Away`, `BT_WorldCheck_AML`, `BT_Gong_Call_Sentiment`, `BT_Offer_Eligibility`, `BT_Financial_Trades`, `BT_Synth_Relationship_Graph` | n/c |
| `Commercial_Client_Context` | businessCredit, firmographics, esgProfile, boardGovernance, amlScreening, callSentiment, productOpportunities (5), relatedParties (10) | `BT_DNB_Business_Credit`, `BT_Zoominfo_Firmographics`, `BT_MSCI_ESG_Scores`, `BT_Boardex`, `BT_WorldCheck_AML`, `BT_Gong_Call_Sentiment`, `BT_Offer_Eligibility`, `BT_Synth_Relationship_Graph` | n/c |
| `Commercial_Market_Signals` | fundingAndGrowth, buyingIntent (5), jobChanges (5), marketContext | `BT_Harmonic_Company_Signals`, `BT_Demandbase_Intent_Signals`, `BT_UserGems_Job_Changes`, `BT_Moodys_Market_Context` | n/c |

Snapshot tables (`BT_*`) carry one row per account per period for MoneyGuidePro, Claritas, CoreLogic, Gong, WorldCheck, DNB, ZoomInfo, MSCI, BoardEx, Moody's and Harmonic, so those needs take the latest period with limit 1. Plaid held-away has 1 to 5 rows per account-month, Offer_Eligibility 4 to 14 per account, Demandbase 1 to 4 per account-week, UserGems 1 to 11 per account.

## Accounts and money

| Pack | Needs (limit) | Source DMOs | Coverage |
|---|---|---|---|
| `Financial_Accounts_Context` (v2) | ownedFinancialAccounts (10), depositAccounts (5), loans (3), creditCards (5), investmentAccounts (5) | `ssot__FinancialAccountParty` + `ssot__FinancialAccount`, `Deposits`, `Loans`, `ssot__FinancialAccountLimit`, `ssot__FinancialAccountInterestRate`, `ssot__InvestmentAccount` | owned accounts 30,919; deposits 17,832; loans 5,974; credit cards 5,261; investments 4,864 |
| `Trade_Activity_Context` | recentTrades (20), pendingTrades (10) | `BT_Financial_Trades` (7.2M rows) | 36,251 in Dec 2026; 20 to 10,335 trades per account |
| `Transaction_Activity_Context` | recentTransactions (20), pendingTransactions (10) | `ssot__FinancialAccountTransaction` (3.17M rows, key `SFAccountID__c`) | 23,543; 1 to 472 per account |

`ssot__CardAccount__dlm` was not used: it is attached to deposit and loan accounts and its names look like merchant text. Credit cards come from Credit Cards financial accounts instead.

## Service and sentiment

| Pack | Needs (limit) | Source DMOs | Coverage |
|---|---|---|---|
| `Service_Case_Context` | openCases (10), recentClosedCases (5), caseUpdates (10) | `ssot__Case`, `ssot__CaseUpdate` | 15,491 cases |
| `Customer_Satisfaction_Context` | satisfactionHistory (12) | `CSAT_Snowflake` (287,777 rows) | 37,018; 2023-01 to 2026-11; 1 to 47 per account |
| `Interaction_History_Context` | recentInteractions (10) | `InteractionSummary_Home` (10,118 rows) | 8,697 |

## Sales and marketing

| Pack | Needs (limit) | Source DMOs | Coverage |
|---|---|---|---|
| `Lead_Context` (param `lead_id`) | leadProfile (1) | `ssot__Lead` | per lead |
| `Opportunity_Pipeline_Context` | openOpportunities (10), recentClosedOpportunities (5) | `ssot__Opportunity` (key `ssot__CustomerAccountId__c`) | 33,550 rows / 29,685 accounts |
| `Marketing_Engagement_Context` | recentEngagements (10), deliveryIssues (5) | `Marketing_Engagements` | 351,334 rows / 36,251 accounts |
| `Campaign_Membership_Context` | campaignMemberships (10) | `ssot__CampaignMember` + `ssot__AccountContact` + `ssot__Campaign` | 30,388; 1 to 66 per account |

## Relationships and profile

| Pack | Needs (limit) | Source DMOs | Coverage |
|---|---|---|---|
| `Household_Relationships_Context` | accountContacts (10), relationshipNetwork (10) | `ssot__AccountContact`, `BT_Synth_Relationship_Graph` | 242,930 contacts / 30,602 accounts |
| `Client_Goals_Context` | planSummary (1), goals (10) | `ssot__FinancialPlan`, `ssot__FinancialGoal` | n/c |
| `Account_Profile_Context` | personProfile (1), businessProfile (1) | `ssot__Account` | 36,251 person-account rows with income and risk fields; about 10.8k business accounts with revenue |
| `Contact_Points_Context` | contactPreferences (1), emailAddresses (5), phoneNumbers (5), addresses (3) | `ssot__Account`, `ssot__ContactPointEmail`, `ssot__ContactPointPhone`, `ssot__ContactPointAddress` | 36,282 / 36,282 / 36,262 |

## Knowledge

| Pack | Needs (limit) | Source | Notes |
|---|---|---|---|
| `Product_Knowledge` (param `query`) | productBrochureText (2) | `Financial_Products_Brochures_chunk__dlm` | relevance search, not a record lookup |

## Value notes for `Account_Profile_Context`

`Net_Worth_Currency__c`, `Lifetime_Value_Currency__c` and `Total_Revenue_Currency__c` have `_Currency` in the name but hold the amounts. Sample: net worth 5,000,000, lifetime value 87,500, total revenue 1,208,846.
