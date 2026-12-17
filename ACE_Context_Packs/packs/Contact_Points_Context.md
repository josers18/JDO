# Contact_Points_Context

## Purpose
Gives an agent the client's contact details and communication preferences: emails, phone numbers, addresses, preferred contact method and opt-outs, so outreach goes to the right place and respects consent. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### contactPreferences
From ssot__Account__dlm, the account whose ssot__Id__c equals :account_id, with FinServ_ContactPreference_pc__c, FinServ_CommunicationPreferences_pc__c, FinServ_PrimaryLanguage_pc__c, PersonDoNotCall__c, PersonHasOptedOutOfEmail__c and Marketing_Opt_Out_Bool__c. Return no records when none exist.

Limit: 1

### emailAddresses
From ssot__ContactPointEmail__dlm joined to ssot__Account__dlm, the email addresses where ssot__ContactPointEmail__dlm.ssot__PartyId__c equals ssot__Account__dlm.ssot__PartyId__c and ssot__Account__dlm.ssot__Id__c equals :account_id, with ssot__EmailAddress__c, ssot__IsActive__c and ssot__EmailLatestBounceReasonText__c. Return no records when none exist.

Limit: 5

### phoneNumbers
From ssot__ContactPointPhone__dlm joined to ssot__Account__dlm, the phone numbers where ssot__ContactPointPhone__dlm.ssot__PartyId__c equals ssot__Account__dlm.ssot__PartyId__c and ssot__Account__dlm.ssot__Id__c equals :account_id, with ssot__FormattedE164PhoneNumber__c, ssot__ForPersonalUse__c, ssot__ForBusinessUse__c and ssot__IsActive__c. Return no records when none exist.

Limit: 5

### addresses
From ssot__ContactPointAddress__dlm joined to ssot__Account__dlm, the addresses where ssot__ContactPointAddress__dlm.ssot__PartyId__c equals ssot__Account__dlm.ssot__PartyId__c and ssot__Account__dlm.ssot__Id__c equals :account_id, with ssot__AddressLine1__c, ssot__CityName__c, ssot__StateProvinceName__c, ssot__PostalCodeText__c and ssot__CountryName__c. Return no records when none exist.

Limit: 3
