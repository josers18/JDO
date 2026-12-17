# Opportunity_Pipeline_Context

## Purpose
Gives a relationship manager or sales agent the open and recently closed opportunities for one client account, with stage, amount, probability, close date and next step, so conversations and outreach reflect the live pipeline. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client account (18 characters, starts with 001)

## Data Needs
### openOpportunities
From ssot__Opportunity__dlm, the opportunities whose ssot__CustomerAccountId__c equals :account_id and whose ssot__OpportunityStageId__c (the stage name) does not contain Closed, with ssot__Name__c, ssot__OpportunityStageId__c, ssot__OpportunityTypeId__c, ssot__TotalAmount__c, ssot__Probability__c, ssot__CloseDate__c and ssot__NextStep__c, earliest ssot__CloseDate__c first. Return no records when none exist.

Limit: 10

### recentClosedOpportunities
From ssot__Opportunity__dlm, the opportunities whose ssot__CustomerAccountId__c equals :account_id and whose ssot__OpportunityStageId__c (the stage name) contains Closed, with ssot__Name__c, ssot__OpportunityStageId__c, ssot__OpportunityTypeId__c, ssot__TotalAmount__c and ssot__CloseDate__c, most recent ssot__CloseDate__c first. Return no records when none exist.

Limit: 5
