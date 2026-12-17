# Commercial_Client_Context

## Purpose
Gives a commercial banking relationship manager agent a grounded snapshot of one business client account: credit risk, firmographics, ESG, board governance, AML screening, call sentiment, product opportunities and related parties, so reviews and outreach use the client's real data. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client's business account (18 characters, starts with 001)

## Data Needs
### businessCredit
From BT_DNB_Business_Credit__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with dnb_rating__c, paydex_score__c, composite_risk_score__c, failure_risk_score__c, delinquency_predictor_score__c, financial_strength_tier__c, supplier_risk_level__c and corporate_family_size__c. Return no records when none exist.

Limit: 1

### firmographics
From BT_Zoominfo_Firmographics__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with employee_band__c, revenue_band__c, industry_naics_code__c, hq_state_code__c, founded_year__c and website_domain__c. Return no records when none exist.

Limit: 1

### esgProfile
From BT_MSCI_ESG_Scores__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with msci_esg_rating__c, esg_score_overall__c, environmental_score__c, social_score__c, governance_score__c, controversy_flag_count__c and top_controversy_category__c. Return no records when none exist.

Limit: 1

### boardGovernance
From BT_Boardex__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_month__c, with board_size__c, board_independence_pct__c, ceo_tenure_years__c, governance_rating__c, exec_turnover_flag__c and recent_governance_event_date__c. Return no records when none exist.

Limit: 1

### amlScreening
From BT_WorldCheck_AML__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_date__c, with overall_risk_rating__c, pep_hit__c, sanctions_hit__c, adverse_media_hit__c, risk_jurisdiction_tier__c, change_since_last_run__c and last_screened_at__c. Return no records when none exist.

Limit: 1

### callSentiment
From BT_Gong_Call_Sentiment__dlm, for the account whose account_id__c equals :account_id, taking only the rows in its most recent profile_week__c, with overall_sentiment__c, sentiment_trend__c, deal_risk_score__c, key_topics_flags__c, last_call_date__c, next_scheduled_call_date__c and rm_name__c. Return no records when none exist.

Limit: 1

### productOpportunities
From BT_Offer_Eligibility__dlm, the offers for the account whose account_id__c equals :account_id, with product_family__c, action_code__c, recommended_action_rank__c, conversion_probability__c, expected_value_uplift__c and recommended_channels__c, lowest recommended_action_rank__c first. Return no records when none exist.

Limit: 5

### relatedParties
From BT_Synth_Relationship_Graph__dlm, the relationships where src_account_id__c equals :account_id, with dst_account_id__c, edge_type__c, edge_weight__c, confidence_pct__c and edge_last_seen_date__c, highest edge_weight__c first. Return no records when none exist.

Limit: 10
