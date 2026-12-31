# Context-pack scenarios

Generated from `shared/memoryDemo.ts` by `npm run docs:scenarios`; don't edit by hand.

Scenarios are suggested for each customer from what's in their profile: their Agent Memory memories and the nine context packs. Each scenario shows the memories and records it's built on.

## Presenter flow

1. In the Memory tab, pick the customer.
2. Open **Prompts** and click **Suggest scenarios**. It takes about a minute; the set is saved for that customer until you suggest again.
3. If the scenario has an **Earlier** line, insert it and send it, then wait for the memory list to show the new note (it refreshes every 10 seconds). Scenarios built on an existing memory have no Earlier line.
4. Start a new conversation, insert **Today** and send it. The Wire shows the context-pack reads under the turn.

Each scenario also has a Cumulus brief, which assumes the client's Account page is open in the console, and a Claude prompt with the customer's name and account ID filled in. Banker scenarios are prompts for Cumulus or Claude only.

## Claude/ChatGPT instructions

Paste once into a Claude project or a ChatGPT custom GPT.

```text
You're helping a banker at Cumulus Bank. You have the Data 360 MCP tools. Customers are identified by a Salesforce account ID starting with 001; the agent is `Customer_Context_Agent`.
- What the customer said or prefers: `d360_agent_memory_search` with `conversationOwnerId` = the account ID, `ownerType` "Individual", `agentId` "Customer_Context_Agent" and a short `searchQuery`. Use `d360_agent_memory_list` for the full list.
- Bank data: create a conversation once with `d360_agent_conversation_create`, then call `d360_agent_context_get` with `contextPack.name` set to the pack and `dataNeeds` listing the pack's data needs below, each with one parameter `account_id` = the account ID. The call fails without `dataNeeds`.
- Packs:
  - `Service_Case_Context`: open and recent cases: lost or stolen cards, disputes, missing deposits. Data needs: openCases, recentClosedCases, caseUpdates
  - `Financial_Accounts_Context`: accounts, balances, cards, loans and the last deposit. Data needs: ownedFinancialAccounts, depositAccounts, loans, creditCards, investmentAccounts
  - `Transaction_Activity_Context`: recent charges, deposits and pending transactions. Data needs: recentTransactions, pendingTransactions
  - `Contact_Points_Context`: contact preferences, alert channels and the mailing address. Data needs: contactPreferences, emailAddresses, phoneNumbers, addresses
  - `Wealth_Client_Context`: retirement plan, plan success and target age (retirement questions only). Data needs: financialPlan, heldAwayAssets, demographics, propertyRecord, recentLifeEvents
  - `Client_Goals_Context`: savings and life goals and their progress. Data needs: planSummary, goals
  - `Interaction_History_Context`: recent calls and what was resolved. Data needs: recentInteractions
  - `Customer_Satisfaction_Context`: CSAT and NPS over the last 12 months. Data needs: satisfactionHistory
  - `Retail_Client_Context`: segment, sentiment, risk rating and the next scheduled call. Data needs: demographics, propertyRecord, heldAwayAssets, amlScreening, callSentiment, nextBestOffers, recentTrades, relatedParties
- Cite which tool each fact came from. Never invent a fact that no tool returned.
```
