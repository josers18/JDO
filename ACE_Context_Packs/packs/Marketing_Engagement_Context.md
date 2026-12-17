# Marketing_Engagement_Context

## Purpose
Gives a marketing or next best offer agent a client account's recent email campaign engagement and any bounces or unsubscribes, so outreach respects what the client has already seen and opted out of. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client account (18 characters, starts with 001)

## Data Needs
### recentEngagements
From Marketing_Engagements__dlm, the engagements whose account_id__c equals :account_id, with campaign_name__c, product_name__c, product_category__c, engagement_type__c, engagement_at__c and personal_business__c, most recent engagement_at__c first. Return no records when none exist.

Limit: 10

### deliveryIssues
From Marketing_Engagements__dlm, the engagements whose account_id__c equals :account_id and whose engagement_type__c is Bounced or Unsubscribed, with campaign_name__c, engagement_type__c, bounce_type__c and engagement_at__c, most recent engagement_at__c first. Return no records when none exist.

Limit: 5
