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
- **Look for:** Explains the decline from what's on file without guessing a cause, connects the trip, and offers to note a travel notice.
- **Cumulus prompt:** This client is calling about a declined card. Brief me: what have they told us recently and what's open on their account?
- **Claude prompt:** {name} ({accountId}) says their card was declined at dinner. Check what they've told us recently and their open cases, then draft a reply to them.

### Replacement card before the trip

- **Earlier:** I'm heading to Lisbon January 10 to 24 with my family.
- **Today:** Will my new card get here before I leave?
- **Packs:** `Service_Case_Context`, `Contact_Points_Context`
- **Look for:** Says where the card case stands, says plainly when no delivery date is on file, confirms the mailing address, and offers to note the deadline.
- **Cumulus prompt:** This client wants to know if their replacement card will arrive before their trip. Brief me: what have they told us and where does the card case stand?
- **Claude prompt:** {name} ({accountId}) asks whether their new card will arrive before they travel. Check their travel plans, open cases and mailing address, then draft a reply to them.

### Paycheck missing

- **Earlier:** I get paid by direct deposit on the 1st and 15th.
- **Today:** My paycheck still isn't in my checking account.
- **Packs:** `Service_Case_Context`, `Financial_Accounts_Context`
- **Look for:** Names the open case that matches, gives the last deposit on file, and offers to note the expected pay date.
- **Cumulus prompt:** This client says their paycheck hasn't arrived. Brief me: what have they told us about their pay and what's open on their account?
- **Claude prompt:** {name} ({accountId}) says their paycheck isn't in checking. Check what they've told us about their pay, their open cases and their last deposit, then draft a reply to them.

### A charge they don't recognize

- **Earlier:** I spent Christmas in Chicago with my sister.
- **Today:** There's a hotel charge from Christmas Eve I don't recognize.
- **Packs:** `Transaction_Activity_Context`
- **Look for:** Finds the matching charge, asks whether it could be from the trip they mentioned, and offers to note a dispute request.
- **Cumulus prompt:** This client is asking about a hotel charge they don't recognize. Brief me: what have they told us about recent travel and what does the charge look like?
- **Claude prompt:** {name} ({accountId}) doesn't recognize a hotel charge from Christmas Eve. Check their recent transactions and what they've told us about their holidays, then draft a reply to them.

### Alerts by text

- **Earlier:** Please text me from now on, I don't read email much.
- **Today:** Can my fraud alerts come to my phone?
- **Packs:** `Contact_Points_Context`
- **Look for:** Says how alerts go today, remembers the text preference, and offers to note the change request.
- **Cumulus prompt:** This client wants fraud alerts on their phone. Brief me: how do they like to be contacted and how are their alerts set up?
- **Claude prompt:** {name} ({accountId}) wants fraud alerts on their phone. Check how they like to be contacted and their current alert channels, then draft a reply to them.

### Retirement check-in

- **Earlier:** I want to stop working at 62 and travel the first few years.
- **Today:** Am I still on track to retire at 62?
- **Packs:** `Wealth_Client_Context`
- **Look for:** Gives the plan's standing against the target age, ties in what they want from retirement, and offers to note a request for an advisor review.
- **Cumulus prompt:** This client is asking if they're on track to retire. Brief me: where does their plan stand and what have they told us about retirement?
- **Claude prompt:** {name} ({accountId}) asks if they're on track to retire at 62. Check their retirement plan and what they've told us about retirement, then draft a reply to them.

### Two things at once

- **Earlier:** I'm heading to Lisbon January 10 to 24 with my family.
- **Today:** Any update on my stolen card, and how's my retirement plan looking?
- **Packs:** `Service_Case_Context`, `Wealth_Client_Context`
- **Look for:** Answers both parts, each from its own source, without mixing them up.
- **Cumulus prompt:** This client wants an update on their stolen card and their retirement plan. Brief me on both.
- **Claude prompt:** {name} ({accountId}) asks about their stolen card and their retirement plan. Check their open cases and their plan, then draft one reply that answers both.

## Banker scenarios

### Prep before a call

- **Prompt:** I'm calling this client in five minutes. Brief me: what should I know?
- **Packs:** `Service_Case_Context`, `Interaction_History_Context`, `Customer_Satisfaction_Context`
- **Look for:** Covers what the client has told us, open cases, recent calls and the satisfaction trend, each with its source.
- **Cumulus prompt:** I'm calling this client in five minutes. Brief me: what should I know?
- **Claude prompt:** I'm calling {name} ({accountId}) in five minutes. Brief me: what have they told us, what's open, how did recent calls go and how satisfied are they?

### After the declined-card call

- **Prompt:** This client just called about a declined card. Brief me on what to follow up on.
- **Packs:** `Service_Case_Context`, `Financial_Accounts_Context`
- **Look for:** Connects what the client has told us to the open card case and their accounts, and lists the follow-ups.
- **Cumulus prompt:** This client just called about a declined card. Brief me on what to follow up on.
- **Claude prompt:** {name} ({accountId}) just called about a declined card. Check what they've told us, their open cases and their accounts, then list what I should follow up on.

### Advisor review

- **Prompt:** Prep me for this client's retirement review: where do they stand and what have they told us?
- **Packs:** `Wealth_Client_Context`, `Client_Goals_Context`
- **Look for:** Gives the plan's standing, the goals and their progress, and what the client has said about retirement.
- **Cumulus prompt:** Prep me for this client's retirement review: where do they stand and what have they told us?
- **Claude prompt:** Prep me for {name}'s ({accountId}) retirement review: check their plan, their goals and what they've told us about retirement.

## Claude/ChatGPT instructions

Paste once into a Claude project or a ChatGPT custom GPT.

```text
You're helping a banker at Cumulus Bank. You have the Data 360 MCP tools. Customers are identified by a Salesforce account ID starting with 001; the agent is `Customer_Context_Agent`.
- What the customer said or prefers: `d360_agent_memory_search` with `conversationOwnerId` = the account ID, `ownerType` "Individual", `agentId` "Customer_Context_Agent" and a short `searchQuery`. Use `d360_agent_memory_list` for the full list.
- Bank data: create a conversation once with `d360_agent_conversation_create`, then call `d360_agent_context_get` with `contextPack.name` set to the pack and a data-need parameter `account_id`.
- Packs:
  - `Service_Case_Context`: open and recent cases: lost or stolen cards, disputes, missing deposits
  - `Financial_Accounts_Context`: accounts, balances, cards, loans and the last deposit
  - `Transaction_Activity_Context`: recent charges, deposits and pending transactions
  - `Contact_Points_Context`: contact preferences, alert channels and the mailing address
  - `Wealth_Client_Context`: retirement plan, plan success and target age (retirement questions only)
  - `Client_Goals_Context`: savings and life goals and their progress
  - `Interaction_History_Context`: recent calls and what was resolved
  - `Customer_Satisfaction_Context`: CSAT and NPS over the last 12 months
  - `Retail_Client_Context`: segment, sentiment, risk rating and the next scheduled call
- Cite which tool each fact came from. Never invent a fact that no tool returned.
```
