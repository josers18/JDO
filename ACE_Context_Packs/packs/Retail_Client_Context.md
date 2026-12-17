# Retail_Client_Context

## Purpose
Gives a retail banking agent a grounded snapshot of one customer account: demographics, property, held-away assets, AML screening, call sentiment, best offers, recent trades and related parties, so service answers and next best offers use the customer's real data.

## Parameters
- account_id: the CRM Account record id of the client's person account (18 characters, starts with 001)

## Data Needs
### demographics
From BT_Claritas_Demographics__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with prizm_segment_name__c, life_stage__c, household_composition__c, estimated_net_worth_band__c, investment_propensity_score__c and wealth_propensity_score__c. Return no records when none exist.

Limit: 1

### propertyRecord
From BT_Corelogic_Property__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_quarter__c, with primary_property_type__c, estimated_property_value__c, outstanding_mortgage_balance__c, equity_usd__c, loan_to_value_pct__c and is_owner__c. Return no records when none exist.

Limit: 1

### heldAwayAssets
From BT_Plaid_Held_Away__dlm, the held-away accounts for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with institution_name__c, institution_type__c, account_type__c, balance_usd__c, is_active__c and last_transaction_date__c, largest balance_usd__c first. Return no records when the account has no held-away accounts.

Limit: 5

### amlScreening
From BT_WorldCheck_AML__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_date__c, with overall_risk_rating__c, pep_hit__c, sanctions_hit__c, adverse_media_hit__c, risk_jurisdiction_tier__c, change_since_last_run__c and last_screened_at__c. Return no records when none exist.

Limit: 1

### callSentiment
From BT_Gong_Call_Sentiment__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_week__c, with overall_sentiment__c, sentiment_trend__c, deal_risk_score__c, key_topics_flags__c, last_call_date__c, next_scheduled_call_date__c and rm_name__c. Return no records when none exist.

Limit: 1

### nextBestOffers
From BT_Offer_Eligibility__dlm, the offers for the account whose account_id__c equals :account_id, with product_family__c, action_code__c, recommended_action_rank__c, conversion_probability__c, expected_value_uplift__c and recommended_channels__c, lowest recommended_action_rank__c first. Return no records when none exist.

Limit: 5

### recentTrades
From BT_Financial_Trades__dlm, the trades for the account whose account_id__c equals :account_id, with trade_date__c, instrument_name__c, instrument_category__c, trade_side__c, quantity__c, price__c, total_trade__c and trade_status__c, most recent trade_date__c first. Return no records when none exist.

Limit: 10

### relatedParties
From BT_Synth_Relationship_Graph__dlm, the relationships where src_account_id__c equals :account_id, with dst_account_id__c, edge_type__c, edge_weight__c, confidence_pct__c and edge_last_seen_date__c, highest edge_weight__c first. Return no records when none exist.

Limit: 10
