# Campaign_Membership_Context

## Purpose
Gives a marketing or service agent the campaigns the client's contacts are members of, with membership status and whether they responded, so conversations reflect recent outreach. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### campaignMemberships
From ssot__CampaignMember__dlm joined to ssot__AccountContact__dlm on ssot__IndividualId__c and to ssot__Campaign__dlm on ssot__CampaignId__c equals ssot__Campaign__dlm.ssot__Id__c, the memberships where ssot__AccountContact__dlm.ssot__AccountId__c equals :account_id, with ssot__Campaign__dlm.ssot__Name__c, ssot__CampaignType__c, ssot__CampaignStatus__c, ssot__CampaignStartDate__c, ssot__CampaignMemberStatus__c and ssot__FirstResponseDateTime__c, most recent ssot__CampaignStartDate__c first. Return no records when none exist.

Limit: 10
