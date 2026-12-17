# Household_Relationships_Context

## Purpose
Gives an advisor or service agent the people and relationships around one client account: the contacts on the account with their roles and details, and the wider relationship network such as advisors, attorneys and accountants, so the agent knows who is connected to the client. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client account (18 characters, starts with 001)

## Data Needs
### accountContacts
From ssot__AccountContact__dlm, the contacts whose ssot__AccountId__c equals :account_id, with ssot__PersonName__c, ssot__Title__c, ssot__AccountContactRoles__c, ssot__MaritalStatus__c, Annual_Income__c and ssot__IsPrimaryMember__c. Return no records when none exist.

Limit: 10

### relationshipNetwork
From BT_Synth_Relationship_Graph__dlm, the relationships where src_account_id__c equals :account_id and edge_type__c is not SELF, with dst_account_id__c, edge_type__c, edge_weight__c, confidence_pct__c and edge_last_seen_date__c, highest edge_weight__c first. Return no records when none exist.

Limit: 10
