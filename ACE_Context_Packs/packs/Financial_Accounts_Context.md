# Financial_Accounts_Context

## Purpose
Gives a banking agent the client's financial account holdings: the accounts they own, current deposit balances and the loans they carry, so service and lending answers use real balances. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### ownedFinancialAccounts
From ssot__FinancialAccountParty__dlm joined to ssot__FinancialAccount__dlm on ssot__FinancialAccountParty__dlm.ssot__FinancialAccountId__c equals ssot__FinancialAccount__dlm.ssot__Id__c, the financial accounts where ssot__FinancialAccountParty__dlm.ssot__AccountId__c equals :account_id, with ssot__FinancialAccount__dlm.ssot__Name__c, ssot__FinancialAccount__dlm.ssot__FinancialAccountType__c, ssot__FinancialAccount__dlm.ssot__FinancialAccountStatus__c and ssot__FinancialAccountParty__dlm.ssot__FinancialAccountRole__c, ordered by ssot__FinancialAccount__dlm.ssot__FinancialAccountType__c. Return no records when none exist.

### depositAccounts
From Deposits__dlm, the deposit accounts for the account whose customerid__c equals :account_id, taking only the rows in its most recent snapshot_date__c, with account_name__c, account_type__c, account_status__c, current_balance__c, average_balance__c, interest_rate__c, last_deposit_amount__c, last_deposit_date__c and account_open_date__c. Return no records when none exist.

Limit: 5

### loans
From Loans__dlm, the loans for the account whose Customer_ID__c equals :account_id, taking only the rows in its most recent Snapshot_Date__c, with Loan_Type__c, Loan_Category__c, Loan_Amount__c, Loan_Balance__c, Interest_Rate__c, Payment_Amount__c, Next_Installment_Due_Date__c and Loan_Term__c. Return no records when none exist.

Limit: 3

### creditCards
From ssot__FinancialAccountParty__dlm joined to ssot__FinancialAccount__dlm, the credit card accounts where ssot__AccountId__c equals :account_id and ssot__FinancialAccountParty__dlm.ssot__FinancialAccountId__c equals ssot__FinancialAccount__dlm.ssot__Id__c and ssot__FinancialAccountType__c equals Credit Cards, joined to ssot__FinancialAccountLimit__dlm on ssot__FinancialAccountId__c where ssot__FinancialLimitType__c equals Total Credit Limit and to ssot__FinancialAccountInterestRate__dlm on ssot__FinancialAccountId__c, with ssot__Name__c, ssot__FinancialAccountStatus__c, ssot__Amount__c as the credit limit and ssot__InterestRatePercent__c. Return no records when none exist.

Limit: 5

### investmentAccounts
From ssot__FinancialAccountParty__dlm joined to ssot__FinancialAccount__dlm, the investment accounts where ssot__AccountId__c equals :account_id and ssot__FinancialAccountParty__dlm.ssot__FinancialAccountId__c equals ssot__FinancialAccount__dlm.ssot__Id__c and ssot__FinancialAccountType__c equals Investments, joined to ssot__InvestmentAccount__dlm on ssot__FinancialAccountID__c, with ssot__Name__c, ssot__FinancialAccountStatus__c, ssot__AnnualYieldPercentage__c, ssot__InvestmentObjective__c and ssot__InvestmentTimeHorizon__c. Return no records when none exist.

Limit: 5
