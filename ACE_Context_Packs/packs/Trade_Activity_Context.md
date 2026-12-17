# Trade_Activity_Context

## Purpose
Gives an advisor or service agent a view of one client's recent trading: the latest trades and any trades still pending, so conversations reflect what the client has actually been doing in the market. The audience is customers: clients and prospects, not employees.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### recentTrades
From BT_Financial_Trades__dlm, the trades for the account whose account_id__c equals :account_id, with trade_date__c, instrument_name__c, instrument_category__c, trade_side__c, trade_type__c, quantity__c, price__c, total_trade__c and trade_status__c, most recent trade_date__c first. Return no records when none exist.

Limit: 20

### pendingTrades
From BT_Financial_Trades__dlm, the trades for the account whose account_id__c equals :account_id and whose trade_status__c equals Pending, with trade_date__c, instrument_name__c, trade_side__c, trade_type__c, quantity__c, price__c, total_trade__c and settlement_date__c, most recent trade_date__c first. Return no records when none exist.

Limit: 10
