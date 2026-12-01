# Video talk track: "Triage & Route"

*Deliver Connected Experiences · UC-16 Client Triage & Routing · Retail Atlas V2 (org jdo-oe0sdd) · Sarah Smith's book · Nicholas J Jacobs. Voiced and recorded 2026-12-01 (rev 2). "Panel" below lists the recorder's actions and targets.*

**Story in one line:** a client emails about a charge he doesn't recognize. Instead of sitting in a generic queue (like his May case did), Agentforce reads the message, Data 360 connects it to his profile, his card transactions and his fraud history, and the request is routed to the right team with the right priority, in minutes. Sarah confirms the route before anything is written to Salesforce.

**Data it stands on (checked 2026-11-25):**
- Nicholas J Jacobs, person account `001am00002AYQKRAA5`, owner Sarah Smith, Mass Affluent, Retail.
- Cumulus Everyday Checking 6927 ($6,068.90) and Cumulus Statement Savings 8313 ($3,997.24).
- Data 360 `ssot__FinancialAccountTransaction__dlm` on checking 6927: $491.71, Grocery Stores and Supermarkets, Nov 24, 2026 (largest charge in the last week; others are $55 to $185).
- Task "Reissue debit card after fraud alert", Sep 14, 2026, Completed (moved from Dec 13, 2024 on 2026-12-01).
- Case 00007854 "Disputed transaction on debit card", Email, Medium, still in the **General** queue since May 26, 2026 (the "before" picture).
- Queues that exist: General, Priority, Back Office, Tier 1/2/3, Messaging, SMS, Social_Queue.

## Panel

| Action / target | What it shows | Recorder waits on |
|---|---|---|
| `triage` (action) | Opens Service desk → new **Triage** lens: the incoming requests not yet routed, newest first | the triage list rendered (`.tr-inbox li`) |
| `inbox` (target) | Incoming list: channel icon, client, first line, minutes since arrival, "Not routed" chip | — |
| `request` (action) | Opens the seeded email request for Nicholas | the request body + "Agentforce is reading…" placeholder |
| `read` (action) | Agentforce triage runs: intent, urgency, suggested route, reasons | the triage card's done state (`[data-triage="ready"]`) |
| `metrics` (target) | Queue metrics strip above the desk: open requests per General/Back Office queue in the banker's book, oldest waiting | — |
| `assessment`, `route`, `reasons` (targets) | Triage card fields: Intent + Urgency in one assessment block; each reason has a source and a date | — |
| `context` (target) | Connected context strip: profile (segment, owner), the matching card transaction, the September fraud alert, the May case still open in General | each row loaded (no "Loading…") |
| `txn` (target) | The $491.71 Nov 24 grocery row from Data 360, highlighted as the match for "the charge" | — |
| `history` (target) | Prior fraud alert Task (Sep 14, 2026) and open Case 00007854 (General queue, May 26) | — |
| `confirm-route` (action) | Review modal: new Case, Type Card dispute, Priority High, Queue Back Office, links the old case, follow-up Task; Submit shows Writing to Salesforce… then Written per item. The modal stays open | "The case and the follow-up are in Salesforce" (`.tr-review-done`) |
| `open-case` (action) | Clicks "Open the new case" and opens the Case in-app on the service lens | the Case view (`.ps-desk-client`) |
| `case` (target) | The new Case in the service lens | — |
| `routed` (target) | Request now shows "Routed to Back Office · High", case number, minutes from arrival to route | — |
| seed / reset (off camera) | Creates the inbound email request for Nicholas at take start; deletes the triage-created Case and any Task from today after the take. Never touches Case 00007854 | — |

Channel note: the request arrives by **email** to keep it simple. Later variants can show SMS or chat landing in the same list.

---

## S01 · Open
- do: slide 12 Retail banking · Deliver connected experiences | One request. *The right team, the right time.* | Sarah Smith, retail relationship banker · Nicholas J Jacobs, a Mass Affluent client | Sep 2026 = His debit card is reissued after a fraud alert ; Nov 24 = A $491.71 charge posts ; *Today = He emails the bank about it | Agentforce triage · Data 360 context · routed in Salesforce

**Say:** Nicholas Jacobs is one of Sarah Smith's clients. This morning, he emails the bank. There's a charge on his debit card, and he doesn't recognize it. Requests like this usually land in a general queue, where they can wait for days. Today, his goes to the right team, at the right time.

## S02 · The incoming requests
- do: triage
- do: voice
- do: point 4 inbox -- New requests, not routed yet

**Say:** Sarah opens her service desk, then triage. These are the requests that came in this morning, by email, text and chat. None of them has been assigned yet. Nicholas's email is at the top.

## S03 · The request
- do: request
- do: voice
- do: point 5 request:I don't recognize -- In his own words

**Say:** She opens it. There's a charge from November twenty fourth, and he doesn't recognize it. Is his card safe? What should he do now? At first, that's all the bank has to go on.

## S04 · Agentforce reads it
- do: read
- do: voice
- do: spot 7 assessment -- Agentforce triage | A card dispute, and it's urgent | Possible fraud ; A past fraud alert on this card

**Say:** Agentforce reads the email, and sorts it. This is a card dispute, and it's urgent. The card already had a fraud alert. Every reason points to a record.

## S05 · Who is he
- do: point 4 context:Mass Affluent -- Data 360 knows the client

**Say:** Dayta 360 has already matched the email to Nicholas. He's a Mass Affluent client in Sarah's book, with everyday checking and savings at the bank.

## S06 · Which charge
- do: spot 7 txn -- Data 360 · card transactions | $491.71 on Nov 24 | A grocery store ; Larger than anything else this week

**Say:** So which charge does he mean? Dayta 360 pulls in his card transactions. On November twenty fourth, there's a charge of four hundred ninety-one dollars and seventy-one cents, at a grocery store. It's larger than anything else he spent this week.

## S07 · What happened before
- do: point 5 history -- Fraud alert in September, a case still waiting

**Say:** And the history matters. His debit card was reissued after a fraud alert, just this September. There's also a dispute case from May. It's still sitting in the general queue.

## S08 · Where it should go
- do: spot 7 route | reasons -- Suggested next step | Back Office disputes, high priority | Card dispute ; Prior fraud alert ; Links the May case

**Say:** So, Agentforce suggests the next step. Send it to the Back Office disputes team. Make it high priority. And link the open case from May. Each reason shows its source, and its date.

## S09 · Sarah confirms
- do: review
- do: voice
- do: point 3 proposal -- Nothing is written until Sarah submits
- do: confirm-route

**Say:** Nothing moves until Sarah says so. She checks the details, and one click sends it to Salesforce.

## S09b · Routed
- do: point 3 proposal -- Written to Salesforce, in minutes
- do: open-case
- do: point 5 case -- The new case, linked to the May case

**Say:** And it's done. A new case goes to the disputes team, marked high priority, and linked to the May case. Sarah opens it and owns the follow-up. From the email to the right team, it took a few minutes.

## S10 · Close
- do: card Agentforce reads the request · Data 360 connects the context *That's the power of Data 360.*

**Say:** Agentforce understood the request. Dayta 360 connected it to the client, his card, and his history. That's the power of Dayta 360.
