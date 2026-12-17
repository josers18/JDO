# Commercial_Market_Signals

## Purpose
Gives a commercial banking relationship manager agent the external signals on one business client: funding and growth, buying intent, executive job changes and market and credit context, so outreach and reviews react to what is changing at the client. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client account (18 characters, starts with 001)

## Data Needs
### fundingAndGrowth
From BT_Harmonic_Company_Signals__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with funding_status__c, last_funding_stage__c, last_funding_date__c, last_round_usd__c, total_raised_usd__c, headcount__c, headcount_growth_6m_pct__c, open_job_postings__c, postings_trend__c, traction_score__c and recently_funded_flag__c. Return no records when none exist.

Limit: 1

### buyingIntent
From BT_Demandbase_Intent_Signals__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_week__c, with intent_topic__c, topic_category__c, intent_score__c, score_delta_wow__c, journey_stage__c, surge_flag__c, researching_competitor__c, weeks_surging__c and last_signal_date__c, highest intent_score__c first. Return no records when none exist.

Limit: 5

### jobChanges
From BT_UserGems_Job_Changes__dlm, for the job changes at the account whose account_id__c equals :account_id, with contact_name__c, contact_persona__c, event_type__c, event_date__c, old_title__c, new_title__c, new_employer_name__c, was_champion__c, was_primary_contact__c, opportunity_score__c and relationship_risk_score__c, most recent event_date__c first. Return no records when none exist.

Limit: 5

### marketContext
From BT_Moodys_Market_Context__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_date__c, with credit_rating__c, rating_outlook__c, outlook_last_changed_date__c, market_cap_usd__c, thirty_day_price_change_pct__c, daily_volatility_pct__c, liquidity_tier__c and rating_agency_flag_count__c. Return no records when none exist.

Limit: 1
