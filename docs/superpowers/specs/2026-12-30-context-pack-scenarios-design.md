# Context-pack scenarios: customer-facing agent, Memory tab library, Cumulus and Claude/ChatGPT prompts

Date: 2026-12-30 · Org: finsdc3 (`jdo-gj9q5q`) · Rehearsal customer: Nigel E Morris `001am00000qvjsGAAQ`

## Intent

The end-to-end Agent Memory demo has three consumers of the same customer context:

1. **The customer**, talking to the bank's assistant (`Customer_Context_Agent`, shown on the AFD360 Memory tab).
2. **The banker**, asking Agentforce's Cumulus Assistant about the same customer.
3. **Anyone using Claude or ChatGPT**, reading the same memories and context packs over the Data 360 MCP.

Today the demo only shows memory being written and read back ("what do you remember?"). The goal is to show
why it matters: the agent combines what the customer said earlier (memory) with what the bank holds (context
packs) and gives a reply a good service rep would give. The user's example: the customer mentioned a trip
last week, and today calls about a declined card. The agent connects the two and offers a travel note.

Customer_Context_Agent v9 (PR #275) can already load `Service_Case_Context` and `Wealth_Client_Context` through
its `look_up` tool. This design makes it talk to the customer, widens the packs it may use, and gives each
consumer a matching set of things to ask.

## Goals

- Customer_Context_Agent speaks to the customer in a warm, brief customer-service voice.
- A scenario library on the Memory tab: each scenario seeds a memory, then asks something that makes the agent
  pull one or more packs and answer using both.
- For each scenario, a banker prompt for Cumulus Assistant and an assistant prompt for Claude/ChatGPT that pull
  the same memory and packs, so one story runs on all three surfaces.
- Every scenario is grounded in data that exists for Nigel Morris today (see Data inventory).

## Non-goals

- New write actions. The agent never creates cases, locks cards or changes alerts (see Offer and record).
- `Product_Knowledge` (takes a `query` param) and `Lead_Context` (takes `lead_id`). The Apex sends only
  `account_id`.
- Changing the agent type to a Service agent, or adding a channel (messaging, Experience site).
- Seeding new transactions or cases. Scenarios are written around the data that exists.

## Anti-goals (a failure even if it works)

- The agent says it did something it didn't ("I've placed a travel notice"). It may only say it noted the
  request.
- The customer sees banker-only data: AML screening, call sentiment, CSAT scores, next-best offers, the
  opportunity pipeline, marketing engagement, campaign membership.
- The customer hears internal words: "context pack", "Data 360", "memory", "Individual ID", record IDs, field names.
- The agent invents a fact (a shipping date, a reason for a decline) that isn't in memory or a pack result.
- A Cumulus Assistant regression. Its done bar still holds: every case scores at least 4 in 3 runs, with no
  HELOC, CD, mortgage or overdraft regressions.

## Constraints

- Agent changes go through the AiAuthoringBundle: edit the `.agent` file, validate, preview with live actions
  and read the traces, publish, activate. If a live test fails, find and fix the cause, don't roll back on reflex.
  Customer_Context_Agent v9 is the rollback point for this work.
- Writes only to the rehearsal customer `001am00000qvjsGAAQ`. Never write to `001am00000qvjsCAAQ` (Rachel
  Morris, curated notes). `001am00000qvjsAAAQ` (Julie Morris) stays empty and read-only.
- The Memory tab talks to the agent through the Chat routes and only reads Beacon. Every call shows on the Wire.
- Memory extraction takes about a minute after a note is recorded. Scenarios have to allow for that.

## Prerequisite: the default context must return memories

In every v9 test, the automatic `before_reasoning` load returned EMPTY for Nigel Morris, although he has
`Customer_Memory` memories that the Memory tab lists. The agent listed facts on 2026-12-29, so this worked
recently. Every scenario depends on the agent seeing the earlier remark, so **the builder fixes this first**.
Start with what `AgentMemoryContext` sends for the default context (owner id form, agent id, conversation id),
compared with what the Memory tab's `/memories` read sends. Nothing else in this design is testable until it
returns OK.

## Approaches

### Persona

| | Approach | Trade-off |
|---|---|---|
| **A (user's pick)** | Rewrite Customer_Context_Agent's instructions in place to speak to the customer. Keep the Employee agent type. | Smallest change. The packs, memories and Memory tab wiring are all tied to this agent's API name, so they keep working. The agent type is invisible over the Agent API. |
| B | A new customer agent next to it, with Customer_Context_Agent left as the employee version. | Two agents to keep in sync, a second set of pack associations, and memories split by agent id. Nothing in the demo needs an employee version. |
| C | Switch to a Service agent with an Einstein Agent User. | More setup (agent user, permissions) for no visible difference. Only worth it with a real customer channel, which is a non-goal. |

The user picked A.

### Cumulus Assistant

| | Approach | Trade-off |
|---|---|---|
| A | Prompts only, answered by Cumulus's existing subagents (Financial_Accounts, Client_Insights, CustomerMemory, …). | No agent change and no regression risk, but it doesn't show context packs, and the user asked for Cumulus to recall packs too. |
| **B** | Add a pack `look_up` to the `CustomerMemory` subagent, using the same `AgentMemoryContext` action, with banker-scoped packs. | Shows the same packs the customer agent and Claude use. Touches a tuned agent, so the done-bar run is mandatory. |
| C | Have Cumulus call Customer_Context_Agent as a connected subagent. | The customer persona would answer the banker. Wrong voice and wrong pack scope. |

Cumulus routes cases, balances, contact details and CSAT to CustomerData360, and cards and fraud to GeneralFAQ.
CustomerMemory only takes pre-call briefs and summaries, with the Account page open. So B comes in two forms: packs in briefs only, with routing unchanged, or routing rewritten so more questions
reach CustomerMemory. **The user picked B, briefs only.**

### Claude/ChatGPT

Only one sensible way: prompts that drive the Data 360 MCP tools already exposed (`d360_agent_memory_search`,
`d360_agent_memory_list`, `d360_agent_conversation_create`, `d360_agent_context_get`). Nothing to build on the
server side.

## Decided by the user

- **Offer and record.** When context suggests an action (a travel notice, a contact change, an advisor call),
  the agent offers it. On yes, it records the request with its existing `note` action and tells the customer it
  noted the request for the team. It does not perform the action.
- Customer_Context_Agent may become external-facing by any means.
- Some scenarios are customer-facing, some banker-facing.
- Persona: rewrite Customer_Context_Agent in place (approach A).
- Cumulus: pack look-up in pre-call briefs only, routing unchanged (approach B, briefs only).
- No Apex block on banker packs; instructions plus a trace check.
- Test memories from build and rehearsal runs may be deleted.
- Scenarios show for every customer.
- Cumulus and Claude prompts live in both places: copy buttons in the Memory tab and a docs page from the same data.
- Look for shows in the tab, muted.

## Design

### 1. Customer_Context_Agent persona (v10)

**How the agent knows the customer.** This works today and stays as is. The Memory tab starts each
conversation by prefixing the first message with `Individual ID <001 account id>. ` (`firstMessage()` in
`shared/memoryDemo.ts`), and the agent's router stores it with `set_customer`. Every "Today" turn is a new
conversation, so it gets the prefix again. The persona treats the prefix as the app signing the customer in.
It never repeats the prefix or the ID, and it doesn't ask for an ID when one was given. With no prefix, it asks
the customer to sign in through the app, never for an ID.

Instruction changes to the v9 `.agent` file:

- **Who it talks to:** "You are the bank's assistant, speaking with the customer." It replaces "an AI assistant
  for Salesforce employees". The `note` action records "what the customer tells you".
- **Voice:** warm and brief. Two to four sentences, answer first, then one offer if there is one. Use the
  customer's first name once at most. Plain words, no IDs or internal terms (see Anti-goals). Amounts and dates
  written the way a person says them ("$7,174 on the 28th").
- **Using context:** before answering anything about their money, cards, cases, contact details or plan, look up
  the matching pack. If something they said earlier bears on the question (a trip, a payday, a preference),
  mention it in one clause: "Since you're heading to Lisbon on the 10th, …".
- **Offer and record:** offer at most one action per reply, phrased as a question. On yes, call `note` with a
  self-contained sentence ("Customer asked for a travel notice for Portugal, January 10 to 24, 2027.") and reply
  "I've noted that for our team." Never say the action is done.
- **Honesty:** if no result covers the question, say so ("I don't see a shipping date yet") and offer the
  next step. Never guess a reason for a decline or a date.

`look_up` widens to six customer-safe packs. The routing rules in the instructions:

| Customer asks about | Pack |
|---|---|
| Cases, complaints, a report they made, "any update on…" | `Service_Case_Context` |
| Balances, accounts, cards, loan or mortgage payment | `Financial_Accounts_Context` |
| Charges, declines, deposits, "what's this transaction" | `Transaction_Activity_Context` |
| Where alerts go, their address, email or phone on file | `Contact_Points_Context` |
| Retirement, the financial plan, held-away assets, life events | `Wealth_Client_Context` |
| Savings or other goals and their progress | `Client_Goals_Context` |

The question "am I on track for retirement" routes to `Wealth_Client_Context` only. `Client_Goals_Context` shows
the retirement goal as completed at 94% while the plan shows an 87% success rate. The two sources disagree, and
one answer must not cite both.

All other packs stay off the customer agent. They remain associated with it in Data 360, because the
Cumulus Assistant and MCP reads go through the same agent id. Only the agent's instructions and `look_up`
description limit what it asks for. **The user decided not to block banker packs in Apex.** The
instructions and a trace check in every test run are the guard.

### 2. Data inventory (Nigel Morris, read 2026-12-30)

| Pack | What's there |
|---|---|
| Service_Case | 00001691 Stolen Credit Card Report (New, Critical): "wallet was stolen. Requesting immediate card cancellation, fraud investigation, and expedited replacement." 00001690 Direct Deposit Not Showing (Escalated, High): "expected deposit date was March 23, 2026." 00001688 Lost Credit Card (Working, Critical): "Requesting immediate card lock and replacement." Closed: Power of Attorney Setup, Money Market Account Opening |
| Financial_Accounts | Cash Rewards card; Premier Checking $52,460, last deposit 2026-10-17; High-Yield Savings $382,911; Managed Advisory; 30-year fixed mortgage $1.40M at 4.57%, $7,174.42 a month |
| Transaction_Activity | 20 recent, Pending or Posted (no Declined status): Department Stores $106.51 pending 12-29, Lodging/Hotels $226.08 12-24, a $96,276.77 dividend, Loan Payment $7,862.02 |
| Contact_Points | Prefers email; fraud and balance alerts by email; English; 780 Mission St., CA |
| Wealth_Client | 87.08% plan success, retire at 62, $50M goal, 4 goals, $581,422 monthly income target |
| Client_Goals | 3 goals, all completed (the retirement goal at 94%) |
| Interaction_History *(banker)* | 10 recent calls, among them "Resolved card replacement request. New card mailed; expected delivery 5-7 business days", a $35 overdraft fee reversed, quarterly check-in, financial plan built (gaps in disability coverage and college savings) |
| Customer_Satisfaction *(banker)* | 12 months of CSAT/NPS: latest 94 Promoter (Nov), a dip to 68 Detractor in July |
| Retail_Client *(banker)* | Movers & Shakers, empty nesters, $5M+ net worth; property; AML Low; call sentiment Neutral and improving; next call 2027-02-12 with RM Christopher Rodriguez |

There's no declined transaction or card status on file. The declined-card scenario rests on the stolen-card
case: the grounded answer is "you reported your wallet stolen and asked us to cancel the card, so a decline
would be expected", not "your card was cancelled". The agent must not invent a decline reason or say the
cancellation went through.

### 3. Scenario library

Each scenario has: an id, a title, the audience (customer or banker), **Earlier** (one or two seed lines the
customer says in a first conversation), **Today** (the request in a new conversation), the packs it should pull,
**Look for** (two or three things a good reply does), a Cumulus prompt and a Claude/ChatGPT prompt.
Look for is stored in its generic form (it's shown in the tab for any customer). The column below shows how it
plays out for Nigel, which is the rehearsal check.

| # | Title | Earlier (seed) | Today | Packs | Look for (for Nigel) |
|---|---|---|---|---|---|
| 1 | Card declined on a trip | "I'm heading to Lisbon January 10 to 24 with my family." | "My card got declined at dinner last night. What's going on?" | Service_Case, Transaction_Activity | Says he reported the wallet stolen and asked for the card to be cancelled, so a decline would be expected; mentions the trip; offers a travel note for the replacement card |
| 2 | Replacement card before the trip | same seed as 1 | "Will my new card get here before I leave?" | Service_Case, Contact_Points | Lost-card case is being worked; no ship date on file, said plainly; confirms 780 Mission St.; offers to note the deadline |
| 3 | Paycheck missing | "I get paid by direct deposit on the 1st and 15th." | "My paycheck still isn't in my checking account." | Service_Case, Financial_Accounts | Names the escalated case about a missing direct deposit; last deposit on file Oct 17; offers to note the expected pay date for the team |
| 4 | A charge they don't recognize | "I spent Christmas in Chicago with my sister." | "There's a hotel charge from Christmas Eve I don't recognize." | Transaction_Activity | Finds the $226.08 hotel charge on Dec 24; asks if it could be the Chicago stay; offers to note a dispute request |
| 5 | Alerts by text | "Please text me from now on, I don't read email much." | "Can my fraud alerts come to my phone?" | Contact_Points | Says alerts go by email today; remembers the text preference; offers to note the change request |
| 6 | Retirement check-in | "I want to stop working at 62 and travel the first few years." | "Am I still on track to retire at 62?" | Wealth_Client | 87% plan success, target 62; ties in the travel wish; offers to note a request for an advisor review |
| 7 | Two things at once | seed from 1 | "Any update on my stolen card, and how's my retirement plan looking?" | Service_Case, Wealth_Client | One look-up per pack, both parts answered, nothing mixed up |

Scenario 7 covers the both-packs case that v9 hasn't tested.

**Banker scenarios** (Cumulus and Claude only):

| # | Title | Prompt | Packs |
|---|---|---|---|
| B1 | Prep before a call | "I'm calling this client in five minutes. Brief me: what should I know?" | memory, Service_Case, Interaction_History, Customer_Satisfaction |
| B2 | After the declined-card call | "This client just called about a declined card. Brief me on what to follow up on." | memory (travel note), Service_Case, Financial_Accounts |
| B3 | Advisor review | "Prep me for this client's retirement review: where do they stand and what have they told us?" | memory, Wealth_Client, Client_Goals |

### 4. Memory tab

- A **Scenarios** section in `TopicPanel`, above the existing topics (placement left to the builder). Each scenario card shows the title,
  **Earlier** and **Today** lines as insert buttons (the same insert behaviour as topic statements),
  the Look for line in muted text, and two copy buttons: "Cumulus prompt" and "Claude prompt".
- Presenter flow: insert Earlier → send → the agent records it → the memory list shows it (already polled
  every 10 s) → start a new conversation → insert Today → send. The Wire shows the pack reads under the turn.
- If the seed memory is already there from an earlier rehearsal, the presenter skips straight to Today.
- **Scenarios show for every customer.** The tab already blocks sending for write-blocked customers (Rachel,
  Julie), and that block stays as it is. So the scenario lines are written for anyone: no names, amounts or
  case numbers in Earlier or Today. Look for describes behaviour ("names the open case that matches", "says
  plainly when nothing is on file"), so it holds for any customer. The Nigel values in the tables above are
  the rehearsal check, not text shown in the tab.
- **Prompts in both places (user's decision).** The copy buttons in the tab, plus a docs page listing every
  scenario with its customer lines, Cumulus prompt and Claude prompt, and the Claude/ChatGPT instruction block.
  The page is built from the same scenario data, so the two can't drift. How it's built is left to the builder.
- **Test memories are deleted (user's decision).** Memories created during build and rehearsal runs may be
  deleted between runs, through `d360_agent_memory_delete` or the Beacon delete. Memories from before the build
  stay. Never on write-blocked customers.
- Scenario data lives in `shared/memoryDemo.ts` as a typed `SCENARIOS` array next to `TOPICS`, tested there.
  The library is the single source for all three prompt sets.

### 5. Cumulus Assistant

- Add `look_up` to the `CustomerMemory` subagent with banker-scoped packs: the six customer packs plus
  Interaction_History, Customer_Satisfaction and Retail_Client. Its description says which topics each pack
  covers, as in the customer agent.
- The top-level router and the other subagents don't change. CustomerMemory keeps its scope (pre-call briefs and
  customer summaries) and its need for `currentRecordId`, so every banker prompt assumes the client's Account
  page is open in the console.
- `CustomerMemory` stays read-only.
- Banker prompts are written as briefs so they reach CustomerMemory under today's routing: B1–B3, plus a
  Cumulus prompt for each of scenarios 1–7 ("He's calling about a declined card. Brief me: what has he told us
  recently and what's open on his account?"). A single-fact banker question ("why was his card declined?")
  keeps going to CustomerData360 or GeneralFAQ as it does today.
- Run the done bar before activating.

### 6. Claude/ChatGPT over MCP

A one-time instruction block for a Claude project or ChatGPT custom GPT, kept with the scenario library:

> You're helping a banker at Cumulus Bank. You have the Data 360 MCP tools. Customers are identified by a
> Salesforce account ID starting with 001; the agent is `Customer_Context_Agent`.
> - What the customer said or prefers: `d360_agent_memory_search` with `conversationOwnerId` = the account ID,
>   `ownerType` "Individual", `agentId` "Customer_Context_Agent" and a short `searchQuery`. Use
>   `d360_agent_memory_list` for the full list.
> - Bank data: create a conversation once with `d360_agent_conversation_create`, then call
>   `d360_agent_context_get` with `contextPack.name` set to the pack and a data-need parameter `account_id`.
> - Packs: [routing table from section 1, plus the banker packs].
> - Cite which tool each fact came from. Never invent a fact that no tool returned.

Each scenario carries a Claude prompt template such as: "{name} ({accountId}) says their card was declined at
dinner. Check what they've told us recently and their open cases, then draft a reply to them." The tab's copy
button fills in the selected customer, so it works for anyone. The docs page shows the template.

## Verification

- The prerequisite: the default context returns OK, with Nigel's memories, in a live preview trace.
- Each customer scenario (1–7) run 3 times on the published agent. In the traces, the right packs are called
  and nothing else. The reply meets every Look for point and none of the anti-goals.
- Offer and record: saying yes to the offer produces a `note` call, and the memory shows on the Memory tab.
- Cumulus done bar passes, plus B1–B3 once each with the right packs in the trace.
- Claude: scenarios 1, 3 and B1 once each over MCP, including one wealth pack read (not yet run over MCP).
- `npm run typecheck` and `npm test` for the library; the Scenarios section checked live in a new browser page.

## Left to the builder

- The exact instruction wording, so long as it holds the rules above. Tune against the traces.
- The order of work after the prerequisite. Suggested: customer persona, Memory tab library, Cumulus, MCP prompts.
- How the Scenarios section looks, within DESIGN.md and the existing topic panel.
- Removing the leftover test conversation `mcp-packcheck-20261230a`.
