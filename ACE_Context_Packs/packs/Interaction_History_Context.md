# Interaction_History_Context

## Purpose
Gives an agent a log of the client's recent interactions and meeting notes, such as digital banking sessions and advisor conversations, with purpose, outcome and next steps, so the agent knows what the client has just been doing. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### recentInteractions
From InteractionSummary_Home__dlm, the interaction summaries for the account whose AccountId__c equals :account_id, with Name__c, InteractionPurpose__c, Status__c, Offering__c, MeetingNotes__c, NextSteps__c and CreatedDate__c, most recent CreatedDate__c first. Return no records when none exist.

Limit: 10
