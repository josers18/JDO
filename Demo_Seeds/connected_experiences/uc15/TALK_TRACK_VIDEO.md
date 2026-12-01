# Video talk track: "Every answer, while they're still talking" (UC-15)

*Deliver Connected Experiences · UC-15 Real-Time Conversation Assistant · Retail Atlas (org jdo-oe0sdd) · Sarah Smith's book · client Joshua U James. DRAFT v2, 2026-11-25. This is the target story and the spec for a panel that does not exist yet. Not voiced.*

**v2 change:** v1 claimed a duplicate mortgage payment. Data 360 shows that pair is one transfer recorded twice: a debit on checking 1154 and a credit on mortgage 9064, 12 seconds apart, every month. No client in the data has a true duplicate loan payment. The story is now about what the data really shows: the payment went up.

**Grounded in live org data (checked 2026-11-25):**
- Joshua U James (`001am00002AYQkoAAH`), owned by Sarah Smith. Cumulus Everyday Checking 1154 (`a7kam00000VTa3qAAD`, $4,634.26) and Cumulus First Mortgage 9064 (`a7kam00000VTa3rAAD`, $301,292.54).
- Data 360 `ssot__FinancialAccountTransaction__dlm`: "Loan Payment" debit from checking of **$3,185.93 on Aug 21, Sep 21 and Oct 21**, then **$3,202.42 on Nov 21** (+$16.49). Each has a matching credit on the mortgage.
- Payroll: "GUSTO PAYROLL DIRECT DEP" $601.22 on Nov 1 and $588.15 on Nov 15.
- Open Case 00009189 "Question about overdraft fee", Critical, Working, origin Chat (May 26).
- Data 360 demographic profile (Nov 1): financial stress Moderate, life stage Young Couples.

The data shows *that* the payment changed, not *why*. The panel must not invent a cause (escrow, rate). It says the reason needs a servicing review.

The recorder logs in as Sarah Smith and opens the Service desk before capture starts. The take writes one Case comment and one Task (S10), so today's Tasks on Joshua's account are deleted, and the Case comment is removed, before and after every take.

## Panel needs (none of this exists yet)

| Cue | What it must show | Done signal the recorder waits on |
|---|---|---|
| `call` (action) | Starts a live conversation with Joshua from the desk. Opens the assistant panel: transcript on the left, Agentforce cards on the right | `.cx-live[data-state="live"]` and the client card rendered |
| `listen <key>` (action) | Plays the next line of the call in its speaker's voice (`call.json`: Sarah is Jessica, Joshua is Chris) and streams it into the transcript at the clip's pace. The narrator is silent while the call plays. After a client line, the assistant updates its cards | The line's `data-line=<key>` is complete. It does not wait for Agentforce, so the call and narration keep going |
| `settle` (action) | Waits for Agentforce to finish the caller lines heard so far, and cuts that wait from the video (the take's clock stops). Place it right before a card that needs the result, with the segment's `voice` after it so the narration starts when the card is on screen | `.cx-assist[aria-busy="false"]` |
| `suggest` (action) | Agentforce drafts a reply the banker can say, built from the facts | `.cx-suggest[data-ready]` |
| `wrap` (action) | Agentforce proposes the after-call writes: a comment on Case 00009189 and a follow-up Task due Monday. Nothing written yet | Proposal modal open with both items |
| `confirm` (action) | One-click submit. Writes the Case comment and the Task | "Written" status on both items |
| `case` (action) | Opens the client's Service tab with the updated Case and new Task | The Task row is visible |
| `who` (target) | Client card: name, products, Data 360 profile badge | |
| `reason` (target) | "What changed" card: the new and old payment, the difference, and its sources | |
| `facts` (target) | Evidence rows, each with a source and a date: Data 360 transactions, the CRM Case, the demographic profile | |
| `pattern` (target) | The row showing $3,185.93 on Aug 21, Sep 21 and Oct 21 | |
| `cushion` (target) | The row comparing the payment with his recent paychecks | |
| `transcript` (target) / `transcript:<text>` | The live transcript, or words in it | |
| `suggest` / `next` (targets) | The suggested reply, and the compliant next step under it | |
| `proposal` / `submit` / `task` (targets) | The wrap-up modal, its Submit button, and the new Task row | |

**The call, both sides** (`call.json`, matching `LIVE_CALL.lines` in the app):
- `a1` Sarah: "Thanks for calling, this is Sarah. How can I help?"
- `q1` Joshua: "Hi, my mortgage payment came out higher this month, and I didn't get any notice. Why did it change?"
- `a2` Sarah: "Let me pull that up for you."
- `q2` Joshua: "Well, money is tight right now. I already got hit with an overdraft fee. Is this going to happen again?"
- `a3` Sarah: her answer in her own words, from the suggested reply and the next step
- `q3` Joshua: "Okay. Thanks, Sarah."

---

## S01 · Open
- do: slide 7 Retail banking · Connected experiences | Every answer, *while they're still talking.* | Sarah Smith, retail banker | Aug to Oct = The mortgage payment is $3,185.93 ; Nov 21 = It posts at $3,202.42 ; *Today = Joshua calls about it | Data 360 profile · Agentforce in the conversation · one update in Salesforce

**Say:** Sarah Smith is a retail banker. Her clients call about everything. And the answer is usually spread across several systems. Today, Joshua James is calling. His mortgage payment just changed, and he wants to know why.

## S02 · The desk
- do: point 4 text:Your working queue -- Sarah's queue, before the call

**Say:** THIS is Sarah's service desk. It holds her open cases and commitments. Joshua isn't at the top. But his call is coming in now.

## S03 · The call starts
- do: voice
- do: call
- do: spot 7 who -- Who's calling | Joshua James, before he says a word | Checking and a first mortgage ; Data 360 profile, this month

**Say:** She takes the call, and the assistant opens beside it. Before Joshua says a word, Sarah knows who he is. He has a checking account and a first mortgage. And Dayta 360 brings his profile into the same view.

## S04 · He explains
- do: listen a1
- do: listen q1
- do: listen a2
- do: voice
- do: point 4 transcript:came out higher -- His words, as he says them

**Say:** As Joshua talks, his words land in the transcript. Sarah doesn't have to take notes.

## S04b · What changed
- do: settle
- do: voice
- do: spot 8 reason -- What changed | The payment went up on Nov 21 | $3,202.42, up from $3,185.93 ; Sixteen dollars and forty-nine cents more

**Say:** While Joshua talks, Agentforce pulls his last four months of payments from Dayta 360. It finds what changed. On November twenty first, his payment was three thousand, two hundred two dollars. That's sixteen dollars and forty-nine cents more than before.

## S05 · Where it came from
- do: point 5 facts -- Every claim has a source and a date

**Say:** And every fact shows where it came from. The payments come from Dayta 360 transactions. The open case comes from Salesforce. And his demographic profile also comes from Dayta 360. It's dated November first.

## S06 · Three months the same
- do: point 5 pattern -- The same amount, three months running

**Say:** Before that, the payment was the same three months in a row: August, September, and October. So this is the first change. Agentforce doesn't guess the reason. It flags it for a servicing review.

## S07 · The bigger picture
- do: spot 7 cushion -- The bigger picture | The payment is larger than his last paychecks | Two paychecks this month, under $610 each ; An open overdraft case, still critical

**Say:** Then it shows Sarah something Joshua didn't say. His last two paychecks were each under six hundred ten dollars. He already has an open case about an overdraft fee, and it's still marked critical. Money is tight.

## S08 · He asks the hard question
- do: listen q2
- do: voice
- do: point 4 transcript:happen again -- The question behind the question

**Say:** That's the question behind the question. He isn't only asking about one payment. He's worried about the next overdraft.

## S08b · A suggested answer
- do: voice
- do: suggest
- do: spot 8 suggest -- A suggested answer | Built only from the evidence | Names the new amount ; Promises a review, not an outcome

**Say:** Agentforce suggests an answer, and it sticks to the evidence. Confirm the new amount, and the date it changed. Explain that a servicing review will find the reason. And link it to his overdraft case, so both get looked at together. No promises about the outcome.

## S09 · The next step
- do: point 5 next -- A compliant next step, for Sarah to choose

**Say:** Below it is the next step. Add the payment change to his open case. Then set a follow-up call for Monday. Here's how Sarah puts it, in her own words.

## S10 · Nothing is written until she submits
- do: listen a3
- do: listen q3
- do: voice
- do: settle
- do: wrap
- do: point 3 submit -- Nothing is written until Sarah submits
- do: confirm
- do: case

**Say:** Joshua gets a real answer, on the first call. When the call ends, the assistant proposes the updates. Nothing is written until Sarah says so. She reviews them, and one click writes both to Salesforce. The case gets the payment change and its sources. And Sarah owns the follow-up, due Monday.

## S10b · On the record
- do: voice
- do: point 5 task -- On Joshua's record, with the evidence

**Say:** And there it is, on Joshua's record. Whoever helps him next sees the whole story. Nobody has to ask him again.

## S11 · Close
- do: card Data 360 knows the client · Agentforce joins the conversation *That's the power of Data 360.*

**Say:** Dayta 360 brought it together: his accounts, his transactions, and his profile. Agentforce listened, and turned it into an answer Sarah could stand behind. That's the power of Dayta 360.
