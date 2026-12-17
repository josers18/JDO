# Lead_Context

## Purpose
Gives a sales agent a grounded profile of one lead: who they are, the company, score, rating, status, source, stated interest and last activity, so follow-up is relevant. The audience is customers: clients and prospects, not employees.

## Parameters
- lead_id: the CRM Lead record id (18 characters, starts with 00Q)

## Data Needs
### leadProfile
From ssot__Lead__dlm, for the lead whose ssot__Id__c equals :lead_id, with Full_Name__c, ssot__Title__c, ssot__CompanyName__c, ssot__LeadRating__c, ssot__LeadStatusId__c, ssot__LeadSourceId__c, ssot__IndustryId__c, ssot__AnnualRevenue__c, ssot__EmployeeCount__c, ssot__IsConverted__c, Lead_Owner__c and Product__c. Return no records when none exist.

Limit: 1
