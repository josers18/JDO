# Service_Case_Context

## Purpose
Gives a service agent a grounded view of one client account's support history: open cases, recently closed cases and the latest case updates, so the agent can pick up where the last contact ended and avoid duplicate cases. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client account (18 characters, starts with 001)

## Data Needs
### openCases
From ssot__Case__dlm, for the cases whose ssot__AccountId__c equals :account_id, with ssot__CaseNumber__c, ssot__Subject__c, ssot__Description__c, ssot__CaseStatusId__c, ssot__CasePriorityId__c, ssot__IsEscalated__c, ssot__Origin__c, ssot__ReasonType__c and ssot__CreatedDate__c, only cases where ssot__IsClosed__c is false, most recent ssot__CreatedDate__c first. Return no records when none exist.

Limit: 10

### recentClosedCases
From ssot__Case__dlm, for the cases whose ssot__AccountId__c equals :account_id, with ssot__CaseNumber__c, ssot__Subject__c, ssot__CaseStatusId__c, ssot__ReasonType__c, ssot__CreatedDate__c and ssot__ClosedDateTime__c, only cases where ssot__IsClosed__c is true, most recent ssot__ClosedDateTime__c first. Return no records when none exist.

Limit: 5

### caseUpdates
From ssot__CaseUpdate__dlm, for the updates on cases whose ssot__AccountId__c in ssot__Case__dlm equals :account_id, matched through ssot__CaseId__c, with ssot__CaseId__c, ssot__Name__c, ssot__Description__c, ssot__Status__c and ssot__LastModifiedDate__c, most recent ssot__LastModifiedDate__c first. Return no records when none exist.

Limit: 10
