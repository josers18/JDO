# Product_Knowledge

## Purpose
Gives an agent the most relevant passages from the published Cumulus Bank product brochures, so product questions are answered from the bank's own material. The audience is customers: clients and prospects, not employees.

## Parameters
- query: the customer's or advisor's question about a Cumulus Bank product

## Data Needs
### productBrochureText
From Financial_Products_Brochures_chunk__dlm, the brochure passages that best match :query, with Chunk__c and SourceRecordId__c (the brochure file path), ordered by relevance to :query. This is searched text, not a record lookup. Return no records when none exist.

Limit: 2
