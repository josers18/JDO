# Account_Profile_Context

## Purpose
Gives an agent the core profile facts held on the CRM account: income, credit score, risk tolerance and service tier for a person, or revenue, headcount, industry and wallet share for a business, so answers fit the client's circumstances. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### personProfile
From ssot__Account__dlm, the account whose ssot__Id__c equals :account_id, with FinServ_AnnualIncome_pc__c, FinServ_Occupation_pc__c, FinServ_CreditScore_c__c, FinServ_RiskTolerance_c__c, FinServ_InvestmentObjectives_c__c, FinServ_TimeHorizon_c__c, FinServ_ClientCategory_c__c, FinServ_ServiceModel_c__c, Tier_c__c, FinServ_KYCStatus_c__c, FinServ_MaritalStatus_pc__c, FinServ_NumberOfDependents_pc__c, FinServ_HomeOwnership_pc__c and FinServ_LengthOfRelationship_c__c. Return no records when none exist.

Limit: 1

### businessProfile
From ssot__Account__dlm, the account whose ssot__Id__c equals :account_id, with ssot__AnnualRevenueAmount__c, ssot__EmployeeCount__c, ssot__PrimaryIndustry__c, NAICS_Code_c__c, SicDesc__c, ssot__AccountType__c, ssot__AccountBusinessType__c, ssot__AccountRatingType__c, Wallet_Share_Percent__c, Net_Worth_Currency__c, Lifetime_Value_Currency__c and Total_Revenue_Currency__c. Return no records when none exist.

Limit: 1
