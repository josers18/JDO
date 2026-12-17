# Transaction_Activity_Context

## Purpose
Gives a banking agent the client's recent account transactions and any pending items, so service and fraud-or-spend conversations reflect what has actually posted on the client's accounts. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### recentTransactions
From ssot__FinancialAccountTransaction__dlm, the transactions for the account whose SFAccountID__c equals :account_id, with ssot__TransactionDate__c, ssot__Description__c, ssot__TransactionAmount__c, ssot__Currency__c, ssot__FinancialTransactionCategory__c, ssot__FinancialAccountTransactionType__c and ssot__FinancialAccountTransactionStatus__c, most recent ssot__TransactionDate__c first. Return no records when none exist.

Limit: 20

### pendingTransactions
From ssot__FinancialAccountTransaction__dlm, the transactions for the account whose SFAccountID__c equals :account_id and whose ssot__FinancialAccountTransactionStatus__c equals Pending, with ssot__TransactionDate__c, ssot__Description__c, ssot__TransactionAmount__c, ssot__Currency__c, ssot__FinancialTransactionCategory__c and ssot__FinancialAccountTransactionType__c, most recent ssot__TransactionDate__c first. Return no records when none exist.

Limit: 10
