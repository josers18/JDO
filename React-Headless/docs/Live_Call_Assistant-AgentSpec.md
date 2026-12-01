# Agent Spec: Live Call Assistant (`Live_Call_Assistant`)

Employee agent (`AgentforceEmployeeAgent`) behind the ReactRetailV2 desk's live-call panel (UC-15). Approved 2026-11-30.

## Purpose
For each new line the client says on a live call (Service Cloud Voice transcript, or the scripted call), classify it into one topic and run that topic's Data 360 lookup as an Agentforce action. The banker's panel renders only what the action returned. The agent never answers the client.

## Flow
```
desk (React) --POST /livecall/assist {accountId, text, sessionId?}--> LiveCallAssistRest.assist (mints requestId)
  -> generateAiAgentResponse(Live_Call_Assistant, "Account Id / Request Id / Client said")
       agent_router --(classify)--> payment_change | fee_overdraft | card_access | listening
       subagent runs its lookup action (Apex invocable, Data 360 via ConnectApi.CdpQuery, owner-book filter)
       action upserts Live_Call_Insight__c {Request_Id__c, Topic__c, Action__c, Heard__c, Evidence__c}
       agent replies: TOPIC=<key>; HEARD=<words>; WHY=<reason>
  <- {topic, heard, why, action, evidence, sessionId, agentMs}
```
Unknown or invalid topic = `none`. No insight record = `none` with no evidence.
If the agent names a lookup topic (or replies blank) but saves no insight, the endpoint asks once more in the same session to call the lookup tool.
The desk sends caller lines in order, one at a time, reusing `sessionId` for the whole call. Measured: about 9 to 12 s per lookup line, about 4 to 7 s for a `none` line; the panel shows "Agentforce is checking what the client just said…" and keeps `.cx-assist` `aria-busy="true"` meanwhile.

## Subagents and actions
| Subagent | Trigger | Action (Apex) | Evidence |
|---|---|---|---|
| `payment_change` | payment amount changed, came out higher, missing notice | `LiveCallPaymentLookup` | Loan Payment + Paycheck transactions, last 120 days (rows) |
| `fee_overdraft` | fee, overdraft, money tight, not enough in account | `LiveCallFeeLookup` | 30-day money in/out (Data 360 transactions), fee postings (non-loan "Fees" rows), fee/overdraft online-banking interactions (Data 360 InteractionSummary_Home), open fee/overdraft Case (SOQL) |
| `card_access` | card, PIN, login, online/mobile access, unrecognized charge | `LiveCallAccessLookup` | Online-banking interactions, last 30 days + 5 most recent debits |
| `listening` | greetings, thanks, anything else | none | none ("Listening… no matching evidence yet") |

All actions: inputs `accountId`, `requestId`, `heardPhrase` (strings); outputs `summary` (shown), `evidence` (JSON, filtered from the agent). They run as the signed-in banker (`with sharing`, `USER_MODE`), refuse accounts not owned by the running user, and filter Data 360 to the running user's book.

## Access
`ReactRetailV2_Access` gains `agentAccesses` for `Live_Call_Assistant`, the three Apex classes, and `Live_Call_Insight__c` access.

## Panel
- Header: real call "Live call · Service Cloud Voice"; scripted "Live call". "Recording-safe simulation" removed.
- Per caller line: `"<heard>" → <Topic> · Agentforce` with the reason, then the topic's cards.
- Scripted and real calls use the same `/livecall/assist` path (`src/atlas/liveCallAssist.ts`); only the transcript source differs.
- The payment topic's transactions feed the What changed card and its facts; the fee topic adds money in/out, fee postings, online banking views and other open fee cases; the card topic shows online banking sessions and latest debits.
