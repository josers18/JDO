# Wealth_Client_Context
## Purpose
Gives a wealth advisor agent a grounded snapshot of one client account: their financial plan, held-away assets, demographics, property, and recent life events, so answers about planning and next best actions use the client's real data. The audience is customers: clients and prospects, not employees.
## Parameters
- account_id: the CRM Account record id of the client's person account (18 characters, starts with 001)
## Data Needs
### financialPlan
From BT_MoneyGuidePro_Financial_Plans__dlm, the financial plan for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with plan_status__c, monte_carlo_success_pct__c, retirement_target_age__c, total_goal_amount_usd__c, goal_count__c and monthly_income_target_usd__c. Return no records when the account has no plan.

Limit: 1

### heldAwayAssets
From BT_Plaid_Held_Away__dlm, the held-away accounts for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with institution_name__c, institution_type__c, account_type__c, balance_usd__c, is_active__c and last_transaction_date__c, largest balance_usd__c first. Return no records when the account has no held-away accounts.

Limit: 10

### demographics
From BT_Claritas_Demographics__dlm, the demographic profile for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with prizm_segment_name__c, life_stage__c, household_composition__c, estimated_net_worth_band__c, investment_propensity_score__c and wealth_propensity_score__c. Return no records when none exist.

Limit: 1

### propertyRecord
From BT_Corelogic_Property__dlm, the property record for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_quarter__c, with primary_property_type__c, estimated_property_value__c, outstanding_mortgage_balance__c, equity_usd__c, loan_to_value_pct__c and is_owner__c. Return no records when none exist.

Limit: 1

### recentLifeEvents
From ssot__PersonLifeEvent__dlm, the life events whose Primary_Person_Id__c equals the PersonContactId__c of the ssot__Account__dlm row whose ssot__Id__c equals :account_id, with ssot__PersonLifeEventType__c, Event_Name__c, ssot__Description__c and ssot__PersonLifeEventDateTime__c, most recent ssot__PersonLifeEventDateTime__c first, only events in the last 12 months. Return no records when none exist.

Limit: 5
