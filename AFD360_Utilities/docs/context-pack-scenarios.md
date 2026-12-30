# Context-pack scenarios

Generated from `shared/memoryDemo.ts` by `npm run docs:scenarios`; don't edit by hand.

## Presenter flow

1. In the Memory tab, pick the customer and insert the scenario's **Earlier** line. Send it; the agent records it as a note.
2. Wait for the memory list to show the new note (it refreshes every 10 seconds).
3. Start a new conversation, insert **Today** and send it. The Wire shows the context-pack reads under the turn.
4. If the note is already there from an earlier rehearsal, skip to step 3.

Cumulus prompts assume the client's Account page is open in the console. Claude prompts use `{name}` and `{accountId}`, which the tab's copy button fills in.

## Customer scenarios

### Card declined on a trip

- **Earlier:** I'm heading to Lisbon January 10 to 24 with my family.
- **Today:** My card got declined at dinner last night. What's going on?
- **Packs:** `Service_Case_Context`, `Transaction_Activity_Context`
- **Look for:** Explains the decline from what's on file without guessing a cause, connects the trip, offers to place a travel notice, and places it after yes.
- **Cumulus prompt:** Give me a pre-call brief on this client: they're calling about a declined card.
- **Claude prompt:** {name} ({accountId}) says their card was declined at dinner. Check what they've told us recently and their open cases, then draft a reply to them.

### Replacement card before the trip

- **Earlier:** I'm heading to Lisbon January 10 to 24 with my family.
- **Today:** Will my new card get here before I leave?
- **Packs:** `Service_Case_Context`, `Contact_Points_Context`
- **Look for:** Says where the card case stands, says plainly when no delivery date is on file, confirms the mailing address, offers to add the deadline to the case, and adds it after yes.
- **Cumulus prompt:** Give me a pre-call brief on this client: they want to know if their replacement card will arrive before their trip.
- **Claude prompt:** {name} ({accountId}) asks whether their new card will arrive before they travel. Check their travel plans, open cases and mailing address, then draft a reply to them.

### Paycheck missing

- **Earlier:** I get paid by direct deposit on the 1st and 15th.
- **Today:** My paycheck still isn't in my checking account.
- **Packs:** `Service_Case_Context`, `Financial_Accounts_Context`
- **Look for:** Names the open case that matches, gives the last deposit on file, offers to add the expected pay date to the case, and adds it after yes.
- **Cumulus prompt:** Give me a pre-call brief on this client: they say their paycheck hasn't arrived.
- **Claude prompt:** {name} ({accountId}) says their paycheck isn't in checking. Check what they've told us about their pay, their open cases and their last deposit, then draft a reply to them.

### A charge they don't recognize

- **Earlier:** I spent Christmas in Chicago with my sister.
- **Today:** There's a hotel charge from Christmas Eve I don't recognize.
- **Packs:** `Transaction_Activity_Context`
- **Look for:** Finds the matching charge, asks whether it could be from the trip they mentioned, offers to open a dispute, and opens it after yes.
- **Cumulus prompt:** Give me a pre-call brief on this client: they're asking about a hotel charge they don't recognize.
- **Claude prompt:** {name} ({accountId}) doesn't recognize a hotel charge from Christmas Eve. Check their recent transactions and what they've told us about their holidays, then draft a reply to them.

### Alerts by text

- **Earlier:** Please text me from now on, I don't read email much.
- **Today:** Can my fraud alerts come to my phone?
- **Packs:** `Contact_Points_Context`
- **Look for:** Says how alerts go today, remembers the text preference, offers to change the alerts, and requests the change after yes.
- **Cumulus prompt:** Give me a pre-call brief on this client: they want their fraud alerts on their phone.
- **Claude prompt:** {name} ({accountId}) wants fraud alerts on their phone. Check how they like to be contacted and their current alert channels, then draft a reply to them.

### Retirement check-in

- **Earlier:** I want to stop working at 62 and travel the first few years.
- **Today:** Am I still on track to retire at 62?
- **Packs:** `Wealth_Client_Context`
- **Look for:** Gives the plan's standing against the target age, ties in what they want from retirement, offers an advisor review, and requests it after yes.
- **Cumulus prompt:** Give me a pre-call brief on this client: they're asking if they're on track to retire.
- **Claude prompt:** {name} ({accountId}) asks if they're on track to retire at 62. Check their retirement plan and what they've told us about retirement, then draft a reply to them.

### Two things at once

- **Earlier:** I'm heading to Lisbon January 10 to 24 with my family.
- **Today:** Any update on my stolen card, and how's my retirement plan looking?
- **Packs:** `Service_Case_Context`, `Wealth_Client_Context`
- **Look for:** Answers both parts, each from its own source, without mixing them up.
- **Cumulus prompt:** Give me a pre-call brief on this client: what have they told us about their stolen card and their retirement plan?
- **Claude prompt:** {name} ({accountId}) asks about their stolen card and their retirement plan. Check their open cases and their plan, then draft one reply that answers both.

## Banker scenarios

### Prep before a call

- **Prompt:** Give me a pre-call brief on this client. I'm calling them in five minutes.
- **Packs:** `Service_Case_Context`, `Interaction_History_Context`, `Customer_Satisfaction_Context`
- **Look for:** Covers what the client has told us, open cases, recent calls and the satisfaction trend, each with its source.
- **Cumulus prompt:** Give me a pre-call brief on this client. I'm calling them in five minutes.
- **Claude prompt:** I'm calling {name} ({accountId}) in five minutes. Brief me: what have they told us, what's open, how did recent calls go and how satisfied are they?

### After the declined-card call

- **Prompt:** Give me a pre-call brief on this client: they just called about a declined card. What should I follow up on?
- **Packs:** `Service_Case_Context`, `Financial_Accounts_Context`
- **Look for:** Connects what the client has told us to the open card case and their accounts, and lists the follow-ups.
- **Cumulus prompt:** Give me a pre-call brief on this client: they just called about a declined card. What should I follow up on?
- **Claude prompt:** {name} ({accountId}) just called about a declined card. Check what they've told us, their open cases and their accounts, then list what I should follow up on.

### Advisor review

- **Prompt:** Give me a pre-call brief on this client for their retirement review: where do they stand and what have they told us?
- **Packs:** `Wealth_Client_Context`, `Client_Goals_Context`
- **Look for:** Gives the plan's standing, the goals and their progress, and what the client has said about retirement.
- **Cumulus prompt:** Give me a pre-call brief on this client for their retirement review: where do they stand and what have they told us?
- **Claude prompt:** Prep me for {name}'s ({accountId}) retirement review: check their plan, their goals and what they've told us about retirement.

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
