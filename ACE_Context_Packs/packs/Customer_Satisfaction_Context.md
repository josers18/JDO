# Customer_Satisfaction_Context

## Purpose
Gives an agent the client's satisfaction history: CSAT and NPS scores over time with their descriptions, so service and retention conversations reflect how the client has felt. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### satisfactionHistory
From CSAT_Snowflake__dlm, the survey scores for the account whose accountid__c equals :account_id, with score_date__c, csat_score__c, csat_description__c, nps_score__c and nps_description__c, most recent score_date__c first. Return no records when none exist.

Limit: 12
