# Client_Goals_Context

## Purpose
Gives a wealth advisor agent a client's financial plan and stated goals, with goal type, status, target date and target amount, so planning conversations stay anchored to what the client is trying to achieve. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client account (18 characters, starts with 001)

## Data Needs
### planSummary
From ssot__FinancialPlan__dlm, the financial plan whose ssot__PartyId__c equals :account_id, with ssot__Name__c, ssot__FinancialPlanType__c, ssot__FinancialPlanStatus__c, ssot__Description__c and ssot__EstimatedSuccessPercent__c. Return no records when none exist.

Limit: 1

### goals
From ssot__FinancialGoal__dlm, the goals whose ssot__FinancialPlanId__c equals the ssot__Id__c of the ssot__FinancialPlan__dlm row whose ssot__PartyId__c equals :account_id, with ssot__Name__c, ssot__FinancialGoalType__c, ssot__FinancialGoalStatus__c, ssot__FinancialGoalPriority__c, ssot__TargetDate__c, ssot__TargetValueAmount__c, ssot__ActualValueAmount__c and ssot__Description__c, earliest ssot__TargetDate__c first. Return no records when none exist.

Limit: 10
