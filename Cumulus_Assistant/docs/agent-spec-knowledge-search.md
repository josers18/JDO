# Agent Spec update: knowledge article search

Status: approved 2026-12-11; shipped as v59 on 2026-12-12. The update below shipped as v60, active in `jdo-gj9q5q` since 2026-12-14 (v59 is the rollback). Agent: `Cumulus_Assistant`.

## Goal

Let the Cumulus Assistant answer from the bank's Salesforce Knowledge articles. Today no action reads them:

- `GeneralFAQ` says it searches knowledge articles, but it has no actions.
- The `knowledge:` block (`rag_feature_config_id`) is not used by any subagent.
- No Data 360 search index holds `Knowledge__kav`.

So "how does a client dispute a charge?" or "how do I apply for an SBA loan?" can only be answered from the brochures or the bank documents.

## What the org has (checked 2026-12-11)

| | |
|---|---|
| Online articles, `en_US` | 42 `FAQ` and 16 `KCSArticle` |
| FAQ fields | Question in `FAQ_Question__c`, answer in `FAQ_Answer__c` ("Details"). Plain text; `Summary` and `Chat_Answer__c` are empty. |
| KCS fields | `FAQ_Answer__c` is empty. The content is in `KCSArticle_Issue__c`, `KCSArticle_Cause__c` and `KCSArticle_Resolution__c`. |
| Topics | FAQ covers products and how-tos: SBA loans, commercial real estate, business line of credit, checking, cards, IRAs, Zelle and wires. KCS covers procedures and policy: disputes, lost cards, fraud, KYC, CTR/SAR, Regulation D, power of attorney and mortgage pre-approval. |
| Excluded | One online article with no record type ("Data 360: BT_Managed_Snowflake DMO Catalog"). It is internal, and the record-type filter drops it. Draft and archived versions are also excluded. |
| SOSL | `FIND {commercial loan apply}` returns Commercial Real Estate Financing, Personal Loan, Auto Loan, SBA Loan Programs and Mortgage Pre-Approval. |
| Access | `sarah.smith@finsdc3.demo` has the Knowledge User license and `DC_CustomerData360_User`. |

**Why Apex:** the standard knowledge action would need a data library that indexes `Knowledge__kav`, and the org has none. SOSL on `Knowledge__kav` already finds the articles and runs as the banker, so it respects their article access.

Including `FAQ_Answer__c` alone would miss all 16 KCS articles, so the action reads both article types.

## New action: `SearchKnowledgeArticles`

| | |
|---|---|
| Target | `apex://DC_KnowledgeSearch` (NEEDS STUB, new class; label "Search Knowledge Articles") |
| Inputs | `query` (required): a few key words from the banker's question, such as "dispute credit card charge". `maxResults` (optional): default 3, maximum 5. |
| Output | `result`: one JSON string `{status, message, articles: [{articleNumber, title, type, question, answer, url}]}`. Errors come back as `status: "ERROR"` with a message, like `SearchCustomerContent`. |

How the Apex works:

- **Search:** SOSL `FIND :terms IN ALL FIELDS RETURNING Knowledge__kav(...) WITH USER_MODE`. It returns only articles with `PublishStatus = 'Online'`, `Language = 'en_US'` and record type `FAQ` or `KCSArticle`.
  - The query is reduced to words. SOSL reserved characters are dropped, and the query is capped at 200 characters.
  - The words are searched together first. If that finds nothing, the search is retried with `OR` between the words.
- **`answer`:**
  - FAQ articles use `FAQ_Answer__c`.
  - KCS articles use Issue, Cause and Resolution, each labelled and joined.
  - HTML is stripped, and each answer is capped at 4,000 characters.
- **Citations:**
  - `question` is `FAQ_Question__c`, or `KCSArticle_Issue__c` for KCS articles.
  - `url` is `/lightning/r/Knowledge__kav/<Id>/view`.
  - The agent cites `title (articleNumber)`.
- **Class:** `with sharing`, one SOSL call per request, and no DML.

## Agent changes (`Cumulus_Assistant.agent`)

1. **`GeneralFAQ`**
   - Gets the `SearchKnowledgeArticles` action and `go_to_Data360Search`.
   - **Instructions:** call `SearchKnowledgeArticles` first with the key words of the banker's question.
     - Answer only from the returned articles, keeping their steps, figures and fees.
     - End with a Sources line listing each article as title and article number.
     - If no article answers the question, say so and `go_to_Data360Search`, which searches the brochures and bank documents.
     - Ask for detail only when the question is too vague to search.
   - **Removed:** the two "escalate to a live agent" lines. This is an employee agent with no live-agent handoff; v58 removed the same offer from `Product_Questions`.
2. **`Product_Questions`**
   - Gets `SearchKnowledgeArticles`.
   - **Order:**
     1. `DC_Product_Feature_Brochure`, as in v58.
     2. If the brochure doesn't cover the question, such as how a client applies, required documents or a process, call `SearchKnowledgeArticles`.
     3. Only if the articles don't cover it either, `go_to_Data360Search`.
   - When an article is used, cite it like `GeneralFAQ` does.
   - The brochure stays first so the answers verified in v58 (Business Term Loan, HELOC 6.99%) don't change.
3. **Router: one added sentence.** Send questions about bank policies, procedures and how-to steps to `GeneralFAQ`. Examples: disputes, lost or stolen cards, fraud, KYC, Regulation D, wires, direct deposit, power of attorney. Questions about products, rates, fees and eligibility still go to `Product_Questions`.
4. **No changes** to the `knowledge:` block, `Data360Search`, `Create_a_Case` or the other subagents.

## Other metadata

- **Permission set:**
  - Add `DC_KnowledgeSearch` to `DC_CustomerData360_User`.
  - Update its description, which today names only the CustomerData360 actions.
  - Bankers also need Knowledge read access; Sarah already has it.
- **Tests:** `DC_KnowledgeSearchTest` inserts FAQ and KCS articles, publishes them with `KbManagement.PublishingService`, and stubs results with `Test.setFixedSearchResults`. It covers:
  - FAQ and KCS answer building;
  - draft articles and articles with no record type are excluded;
  - the OR retry when the combined search finds nothing;
  - query cleanup, the result cap and a blank query.
- **Docs:** add a knowledge section to `AGENTS.md` and `README.md`, and move both to v59.

## Verification

1. Run `sf agent validate authoring-bundle --target-org jdo-gj9q5q`, then run `DC_KnowledgeSearchTest`.
2. Preview with `--use-live-actions` using these utterances, and read the traces for routing and action input:

| Utterance | Expected |
|---|---|
| "How does a client dispute a credit card charge?" | `GeneralFAQ` → `SearchKnowledgeArticles` → KCS 000001422 |
| "What are the Regulation D withdrawal limits?" | `GeneralFAQ` → KCS 000001411 |
| "What documents does a client need for mortgage pre-approval?" | `Product_Questions` or `GeneralFAQ` → KCS 000001391 |
| "Do we offer commercial loans?" then "How can she apply?" | Brochure answer, then knowledge (000001396 / 000001394) or `Data360Search` |
| Regression: "What is the HELOC intro rate?" | Brochure, 6.99% fixed APR for 12 months |
| Regression: "Create a case for this" then "no" | Confirmation prompt, then "No case was created." |
| Regression: "Show trades for Omega, Inc." | `CustomerData360` |

3. Publish and activate v59 only after you approve; v58 stays as the rollback.

## Update: general questions in Product_Questions (approved 2026-12-12, shipped as v60 on 2026-12-14)

"What are the overdraft protection options?" went to `Product_Questions`, and the brochure answer covered one product's overdraft link, so the article search never ran and FAQ 000001376 ("Overdraft Protection Options") was missed.

- **Change:** when the question is about the bank's options, services, fees or rules in general rather than one named product (overdraft protection options, account types, ways to send money), `Product_Questions` also calls `SearchKnowledgeArticles`. It leads with the article answer and its citation, then adds brochure details only where they add to it. Questions that name one product keep the brochure-only path. The router and `GeneralFAQ` are unchanged.
- **Preview (live actions, Julie E Morris's Account):**
  - Overdraft: brochure plus articles; leads with 000001376 and adds the Personal Line of Credit link from the brochure.
  - HELOC and Business Term Loan: brochure only, same answers as v59.
  - "Do we offer commercial loans?": brochure plus articles; adds commercial real estate (000001396) and SBA (000001394).
  - "How can she apply?": routed to `GeneralFAQ`, which is not changed here; online or by phone.
- **Testing Center run `4KBam00000027GjGAI` against v60** (suite now has an overdraft case): every set topic and action assertion passed, and output validation passed on 5 of 6. The HELOC case failed because the brochure output that run had no intro rate; in 4 authoring previews the brochure omitted 6.99% once, and the agent repeated whatever the brochure returned. That variance is in the `Product_Feature_Brochure` prompt, not this change, which leaves the HELOC path unchanged.

## Update: brochure gap fallback (approved 2026-12-14, shipped as v61 on 2026-12-14)

On 2026-12-14 the published v59 answered "What is the HELOC intro rate?" without 6.99% in 5 of 5 runs, so the brochure prompt's variance predates v60.

- **Change:** in `Product_Questions`, when the question names a product and the brochure answer says the figure or detail asked for is not captured, not specified or not in the available information, the agent calls `go_to_Data360Search` instead of answering with the gap. `Data360Search` already retries with 10 results and a shorter key-term query, then tries one other source.
- **Index check:** the HELOC intro rate is in `Bank_Documents` (both wordings) and in `Product_Catalog` only for the key-term query "HELOC fixed introductory APR first 12 months"; `Product_Brochures` did not return it.
- **Preview (live actions):** HELOC 5 of 5 with 6.99% from the brochure, so the fallback did not run; "What is the HELOC annual fee?" handed off to `Data360Search`, which searched `Product_Catalog` and said no annual fee is stated (no application or origination fee). Business Term Loan, overdraft, HELOC minimum draw and Business Term Loan prepayment answers are unchanged.
- **v61 results:**
  - Testing Center run `4KBam00000027ILGAY`: all 6 cases pass `output_validation` 5/5. The only failures are the known blank-expectation false negatives. The suite was unpinned, so this run used v60, not v61 (see the version check below).
  - Published HELOC spot checks: 6.99% in 1 of 5. The 4 misses went through the fallback: `Data360Search` searched `Product_Catalog` with the banker's words, then with "HELOC intro rate" and `maxResults` 10, found nothing and answered with the gap.
  - **Open:** `Data360Search` does not try a second source, though its instructions say to, so the fallback does not yet recover the HELOC intro rate. A follow-up could have it try `Bank_Documents` after `Product_Catalog` for product rates and fees, and use the full word "introductory" in the retry query.

## Update: brochure retrieval and Data360Search source order (approved 2026-12-14, shipped as v62 and prompt version 19 on 2026-12-14)

- **Root cause:** `Product_Feature_Brochure` version 16 grounded only on `Cumulus_Products_Retriever` with 10 results. The 6.99% passage ranks 11th to 13th in `Cumulus_Products` for "introductory" and is not in the top 30 for "intro". In `FileUDMO_SI` (`Bank_Documents`) it ranks first for every wording.
- **Prompt template version 19:**
  - adds `Product_Offers_Retriever` over `FileUDMO_SI` (10 results) as "Product Documents";
  - raises `Cumulus_Products` to 20 results;
  - tells the model to use either source for a figure, to treat "intro" and "introductory" alike, and to give the standard terms first and a campaign offer only with its window, never as current.
  - Version 18 had the retriever but not the campaign rule: one answer led with the ended May 27 to August 31, 2026 campaign rate (6.49%). Version 16 is the rollback.
- **Direct template runs on version 19:** 7 of 7 HELOC runs give 6.99%, with standard terms first. The Business Term Loan prepayment and HELOC annual fee answers are unchanged.
- **v62 `Data360Search`:** retries with the terms written out in full; for a product's rate, APR, fee or term, searches `Bank_Documents` after `Product_Catalog`; gives standard terms before a campaign offer.
- **Preview (live actions):**
  - HELOC 3 of 3 with 6.99%. One run also handed off to `Data360Search`, whose `Product_Catalog` retry with "introductory APR" recovered it.
  - Overdraft still leads with 000001376; the Business Term Loan answer is unchanged.
  - "What do the bank documents say about the HELOC intro rate?" went to `Bank_Documents` and gave the standard rate, then the campaign with its window.
- **Testing Center run `4KBam00000027JxGAI`:** `output_validation` passes on all 6 cases; the only failures are the three blank-topic false negatives. The suite was unpinned, so this run used v60, not v62 (see the version check below).
- **Published v62:** HELOC 5 of 5 with 6.99% (v61: 1 of 5). One reply described the ended campaign in the present tense, though with its dates.
- **Not exercised:** the `Bank_Documents` step after a failed `Product_Catalog` retry, because the retry found the rate.

## Update: past-tense campaign offers and a Bank_Documents case (2026-12-14, prompt version 20)

- **Prompt template version 20:** a campaign or promotional offer is written in the past tense with its window ("a campaign from May 27 to August 31, 2026 offered ..."), never with "provides", "offers" or "is available", and the answer suggests checking with an advisor for a current offer. The model does not know today's date, so the rule applies to every campaign. Version 19 is the rollback; no agent republish was needed.
- **Direct template runs on version 20:** HELOC intro rate 5 of 5 with 6.99%, each giving the 6.49% campaign as "a campaign running from May 27 to August 31, 2026 offered ...". "Are there any HELOC promotions or closing cost offers?" 3 of 3 call it a past campaign with its window and suggest an advisor check. The Business Term Loan prepayment answer is unchanged.
- **Suite case 7:** "What does the OPERS 2026 investment plan project for total investment program costs?" expects `Data360Search` and `SearchCustomerContent`, and the answer $585.1 million, or 45.2 basis points. The OPERS plan is only in `FileUDMO_SI`. Run `4KBam00000027LZGAY` against v62 and prompt version 19: the new case passes topic, action and output; `output_validation` passes 7 of 7, and the only failures are the three blank-topic false negatives.
- **On prompt version 20:**
  - Suite run `4KBam00000027NBGAY` gives the same result: `output_validation` 7 of 7, with only the three blank-topic false negatives.
  - Published v62 HELOC checks: 5 of 5 give 6.99%. The one reply that mentions the 6.49% campaign uses the past tense with its window.
- **`Bank_Documents` fallback, now exercised (authoring preview, live actions):**
  - The figures are the 6-month CD promotional APY (4.45%) and the auto loan $150 closing credit. A text search finds neither in `Cumulus_Products` or `Financial_Products_Brochures`; both are in the offer PDFs in `FileUDMO_SI`.
  - The utterances were "Search the product catalog for the promotional APY on the 6-month CD." and "Search the product catalog for the auto loan closing credit amount."
  - In 2 of 4 runs, `Product_Questions` handed off to `Data360Search`. It searched `Product_Catalog` with the banker's words (5 results), then retried with key terms (10 results), found nothing, and searched `Bank_Documents`, which returned the figure. The answer gave the standard terms first, then the campaign with its window, and cited both files.
  - In the other 2 runs the brochure answered directly from its `Product_Offers` passages, with the campaign in the past tense.
- **Suite case 8 and topic assertions:** "Search the product catalog for the promotional APY on the 6-month CD." expects `DC_Product_Feature_Brochure` (it ran first in all 4 previews) and the standard 4.25% APY with the ended 4.45% campaign in the past tense; its topic stays blank because the final topic can be `Product_Questions` or `Data360Search`. The mortgage case now expects `GeneralFAQ` and the overdraft case `Product_Questions`. Run `4KBam00000027OnGAI` against v62 and prompt version 20: `output_validation` passes 8 of 8, the mortgage and overdraft topic assertions pass, and the only failures are the three blank-expectation false negatives (apply topic and actions, CD topic). The CD answer gave 4.45% (4.55% jumbo) and said the campaign ran from May 27 through August 31, 2026 and has closed.
- **How often the CD question reaches `Data360Search`:** 5 of 5 authoring previews on 2026-12-14 (the previous round: 2 of 4). In every run the brochure output already held 4.45%, yet `Product_Questions` handed off; `Data360Search` searched `Product_Catalog` with the banker's words (5 results), retried with key terms (10 results), then found the figure in `Bank_Documents`. Every answer gave the standard 4.25% first and the campaign in the past tense. Both suite runs below also ended in `Data360Search`.
- **Suite case 9:** "Search the product catalog for the auto loan closing credit amount." expects `DC_Product_Feature_Brochure` (first in 2 of 2 previews) and the $150 closing credit with the 0.25% APR autopay discount from the ended May 27 to August 31, 2026 campaign; only `Cumulus_Auto_Loan_Offer.pdf` in `FileUDMO_SI` holds it. In the previews the brochure answered once and handed off once; that handoff found $150 in `Bank_Documents`.
  - Run `4KBam00000027QPGAY`: `output_validation` 8 of 9. The auto loan case ended in `Data360Search` after one `Product_Catalog` search, said the catalog shows no closing credit and asked whether to search `Bank_Documents` instead of retrying and searching it.
  - Run `4KBam00000027S1GAI`: `output_validation` 9 of 9; the auto loan answer gave $150 with the campaign window, as ended.
  - The only other failures in both runs are the four blank-expectation false negatives (apply topic and actions, CD and auto loan topics).
  - **Open:** `Data360Search` sometimes stops after one `Product_Catalog` search and asks instead of retrying and trying `Bank_Documents`, and the handoff drops a brochure answer that already held the figure.

## Update: answer from the brochure first, and no question before Bank_Documents (approved 2026-12-14, shipped as v63 on 2026-12-14)

**Problem (from the 2026-12-14 offer runs):**
- **Unneeded handoffs:** in 5 of 5 CD previews the brochure output already held 4.45% and had none of the gap wording the v61 rule looks for ("not captured", "not specified", "not in the available information"), yet `Product_Questions` called `go_to_Data360Search`.
  - Likely cause: the banker's words "Search the product catalog …" match the instruction that hands off "so the product catalog and brochures are searched".
  - The handoff costs three extra searches. When `Data360Search` then answers only from its own passages, the brochure's figure is lost.
- **Asking instead of searching:** in suite run `4KBam00000027QPGAY`, `Data360Search` searched `Product_Catalog` once and asked "Would you like me to search current promotional offers in Bank Documents?" instead of retrying and searching `Bank_Documents`.
  - Its fallback sentence names only a "rate, APR, fee or term", so a closing credit, bonus or discount is not clearly covered.
- **Measured auto loan failure rate (agent v62, prompt version 20):** 2 of 5 suite runs fail `output_validation`.
  - Failed: `4KBam00000027QPGAY`, `4KBam00000027TdGAI`.
  - Passed: `4KBam00000027S1GAI`, `4KBam00000027JyGAI`, `4KBam00000027VFGAY`.
  - Both failures have the same pattern: one `Product_Catalog` search, then a question to the banker.
  - Of the 3 passes:
    - one stayed in `Product_Questions` with the brochure answer;
    - two reached `Bank_Documents` after the retry.
  - The CD case passed all 5 runs and ended in `Data360Search` in all 5.
  - Every other case passed all 5 runs, apart from the four blank-expectation false negatives.

**Changes (`Cumulus_Assistant.agent`, instructions only; no new actions, router unchanged):**

1. **`Product_Questions`:** add before the v61 fallback sentence:
   > Before calling go_to_Data360Search, check whether the action's answer already gives the figure or detail the banker asked for, including a campaign or promotional offer with its window. If it does, answer from it and do not call go_to_Data360Search, even when the banker asks you to search the product catalog: the brochure action already searches the product catalog and the product documents.

   The v61 sentence (hand off when the answer says the figure is not captured) and the knowledge-article path stay as they are.
2. **`Data360Search`:**
   - Widen "For a product's rate, APR, fee or term" to "For a product's rate, APR, APY, fee, term, credit, bonus or discount".
   - Add:
     > Do not ask the banker whether to search another source: do the retry and the Bank_Documents search yourself, and ask only after both find nothing.
   - Add:
     > If the conversation already holds an answer from DC_Product_Feature_Brochure with the figure asked for, keep that figure in your answer and cite it.

**Not changed:** the brochure prompt (version 20), `SearchCustomerContent`, the router, `GeneralFAQ`, and the other subagents.

**Verification (authoring preview with live actions on Julie E Morris's Account, then the suite):**

| Utterance | Expected |
|---|---|
| "Search the product catalog for the promotional APY on the 6-month CD." ×5 | Brochure answer with 4.25% and the ended 4.45% campaign; no `Data360Search` handoff in most runs |
| "Search the product catalog for the auto loan closing credit amount." ×5 | $150 with the ended campaign window in every run; if `Data360Search` runs, it searches `Bank_Documents` without asking |
| "What is the HELOC annual fee?" | Still hands off (the brochure gives no annual fee), and `Data360Search` answers from `Product_Catalog` |
| Regression: HELOC intro rate, OPERS program costs, overdraft, Business Term Loan prepayment | Same answers as v62 |

- The suite (9 cases) has to pass `output_validation` 9 of 9, with only the four blank-expectation failures.
- Publish and activate v63 only after you approve. v62 stays as the rollback.
- **Preview (authoring bundle, live actions, validate passed):**
  - CD question: 5 of 5 answered from the brochure with no handoff (v62: 0 of 5). Each gave the standard 4.25% (4.35% jumbo) and the 4.45% (4.55%) campaign as ended.
  - Auto loan question: 5 of 5 answered from the brochure with no handoff and gave $150 with the 0.25% autopay discount, describing the campaign as ended (v62: 1 of 2).
  - "What is the HELOC annual fee?" no longer hands off. The brochure now says the standard HELOC has no annual fee, which `Cumulus_HELOC.pdf` and `Cumulus_HELOC_Offer.pdf` both state, so the expected handoff was out of date.
  - Regressions:
    - HELOC intro rate gives 6.99% from the brochure.
    - OPERS gives $585.1 million and 45.2 bps from `Bank_Documents`.
    - Overdraft leads with 000001376.
    - The Business Term Loan prepayment answer is unchanged.
- **Published v63 (active 2026-12-14; v62 is the rollback):**
  - Published-agent preview: the brochure answered in every run (CD 3 of 3, auto loan 4 of 4), with no handoff.
  - **The first suite runs were v62, not v63.** The suite had no `subjectVersion`, and an unpinned suite keeps the version that was active when it was deployed (#247, while v62 was active), not the active one. The docs say "latest active". Runs `4KBam00000027WrGAI`, `4KBam00000027YTGAY`, `4KBam00000027a5GAA` and five more unpinned runs on 2026-12-14 (`bhGAA`, `dJGAQ`, `evGAA`, `gXGAQ`, `jlGAA`) all ran v62. In each, the offer cases handed off, and `dJGAQ` failed the auto loan case by asking "Would you like me to check current promotional offers in Bank Documents?"
  - How it was found: the planner prompts in `ssot__AiAgentInteractionStep__dlm` for those sessions lack the v63 sentence "already gives the figure" and contain v61's "not captured"; the preview sessions contain it. In the v62 CD session (`01a27613-7572-7a00-9c46-afac386e6a41`) the brochure returned the full answer with the campaign window, `Product_Questions` still handed off, and the final answer lost the window.
  - A probe suite pinned to v63 (`Cumulus_Assistant_Offer_Probe_v63`, 3 runs) answered both offer questions from the brochure 6 of 6 times with no handoff. An unpinned probe deployed while v63 was active (`Cumulus_Assistant_Offer_Probe_Unpinned`, 2 runs) did the same 4 of 4 times.
  - The suite now pins `subjectVersion: v63`. Five pinned runs (`4KBam00000027rpGAA`, `tRGAQ`, `v3GAA`, `wfGAA`, `yHGAQ`) passed `output_validation` 45 of 45. Both offer cases ran in `Product_Questions` with only `DC_Product_Feature_Brochure`, no handoff, 10 of 10. Every offer answer gave the May 27 to August 31, 2026 window, said the campaign had ended, and suggested asking an advisor about a current offer. One CD answer (`v3GAA`) gave only the 4.45% and 4.55% campaign rates and offered to add the standard APY.
  - **`Data360Search` no-ask rule:** v63 already holds. "Use Search Bank Documents, not the brochure: find the auto loan closing credit amount in the product catalog." reached `Bank_Documents` without asking 5 of 5 times on published v63. A firmer wording of the rule also scored 5 of 5 in authoring preview, so it was not kept. With the suite's wording, 5 of 5 authoring previews answered from the brochure with $150, 0.25% and the window, and never reached `Data360Search`.

Work starts after PR #239 merges, on a new branch off main, and goes through a PR. PR #239 holds the v58 `.agent` changes this builds on.

### Which version the earlier suite runs used (checked 2026-12-14)

Each session's planner prompt in `ssot__AiAgentInteractionStep__dlm` was searched for one sentence from each version: v60 "rules in general", v61 "not captured", v62 "introductory, not intro" (it appears only in `Data360Search` steps), v63 "already gives the figure".

| Run | Labeled | Ran |
|---|---|---|
| `4KBam00000027GjGAI` | v60 | v60 |
| `4KBam00000027ILGAY` | v61 | **v60** |
| `4KBam00000027JxGAI` | v62 | **v60** |
| `LZGAY`, `NBGAY`, `OnGAI`, `QPGAY`, `S1GAI`, `TdGAI`, `JyGAI`, `VFGAY`, `WrGAI` | v62 | v62 |

The suite was first deployed while v60 was active (when the overdraft case was added), and it kept running v60 until it was redeployed under v62 with the OPERS case (`LZGAY`). The v61 and v62 Testing Center results above are therefore v60 results; the v61 and v62 preview results are unaffected. No run before the `subjectVersion` pin used v63.

## Update: standard APY before campaign rates (2026-12-14, prompt version 21)

- **Problem:** in pinned v63 run `v3GAA`, the CD answer gave only the 4.45% and 4.55% campaign rates and offered to add the standard APY.
- **Prompt template version 21:** the "Lead with the standard product terms" rule adds: "Always state the standard rate or APY, and the jumbo rate when there is one, before any campaign or promotional rate, even when the question asks only for the promotional one." The rest of version 20 is unchanged. Version 20 is the rollback; no agent republish was needed.
- **Direct template runs on version 21:** "What is the promotional APY on the 6-month CD?" 5 of 5, and the suite wording 1 of 1, gave 4.25% (4.35% jumbo) before the 4.45% (4.55%) campaign, with the campaign in the past tense. HELOC still gives 6.99% first; the auto loan answer gives the standard terms and then the $150 closing credit campaign.
- **Pinned suite run `4KBam00000027ztGAA` (agent v63, prompt version 21):** `output_validation` 9 of 9; the only failures are the four blank-expectation false negatives. The CD case ran in `Product_Questions` with only `DC_Product_Feature_Brochure` and gave 4.25% before 4.45%.
- **CD expected outcome:** now says the standard APY comes first, before any promotional rate. The suite was redeployed (still pinned to v63).
- **Four more pinned runs** (`4KBam000000281VGAQ`, `2837GAA`, `284jGAA`, `286LGAQ`): `output_validation` passed 36 of 36, and both offer cases used only `DC_Product_Feature_Brochure` in `Product_Questions`. The CD answer gave the standard APY first in 4 of 5 runs on version 21 (counting `ztGAA`).
  - `281VGAQ` gave only the 4.45% and 4.55% campaign rates. The judge scored it 3 of 5, which still counts as a pass, so the pass count overstates this case: read the CD score, not only the result.
  - `284jGAA` also scored 3, but its answer gave 4.25% first and the campaign in the past tense; the judge's tense complaint was wrong.
- **Where the standard rate is lost:** in 5 authoring previews the brochure output always listed 4.25% before 4.45%, but one reply dropped the standard rate. The loss is in the `Product_Questions` reply, which narrows to the promotional rate asked for, not in the prompt. A fix needs an agent instruction ("keep the standard rate the brochure gives before any campaign rate") and a new agent version.

## Update: keep the standard rate in the Product_Questions reply (2026-12-15, shipped as v64)

- **Problem:** in v63 run `281VGAQ` and in 1 of 5 authoring previews, the brochure output gave the standard APY first, but the `Product_Questions` reply kept only the campaign rates the banker asked for.
- **Change (`Product_Questions` instructions only):** after "Give the banker the action's answer in full", add:
  > When the action's answer gives a standard rate or APY and a campaign or promotional rate, keep the standard rate, and the jumbo rate when there is one, before the campaign rate in your reply, even when the banker asks only for the promotional rate.
- **Authoring preview (live actions, validate passed):** in 6 of 6 CD previews the reply kept 4.25% before 4.45% (v63: 4 of 5). The HELOC answer still gives 6.99%, and the auto loan answer still gives the $150 campaign.
- **Published v64 (active 2026-12-15; v63 is the rollback).** The suite is pinned to `subjectVersion: v64`.
- **Five pinned runs** (`4KBam000000287xGAA`, `289ZGAQ`, `28BBGAY`, `28CnGAI`, `28EPGAY`): `output_validation` passed 45 of 45.
  - **CD case:** it gave the standard APY first in 5 of 5 runs, using only `DC_Product_Feature_Brochure` in `Product_Questions`.
  - **Scores below 5:**
    - `28BBGAY`'s CD answer scored 3, although it gave 4.25% and 4.35% first and described the campaign in the past tense, so the judge's complaints were wrong.
    - Four answers scored 4 because the judge marked down extra detail: HELOC in `287xGAA`, Regulation D in `289ZGAQ`, and the apply case in `28BBGAY` and `28CnGAI`.
  - **Topic assertions:** apart from the four blank-expectation false negatives, the only failure was in `287xGAA`, where the mortgage case went to `Product_Questions` instead of `GeneralFAQ`. Its answer still scored 5, and the router is unchanged in v64.
- `scripts/summarize_suite_results.py` prints these runs and flags each score below 5 with the judge's explanation.

## Update: always search the articles for documents and processes (2026-12-15, v65 not used, shipped as v66)

- **Problem:** in a v64 suite run, the mortgage pre-approval case went to `Product_Questions`. Its reply gave only the brochure's general document list and did not search the articles, so article 000001391 was not cited.
- **v65 (published, do not activate):** `Product_Questions` always called `SearchKnowledgeArticles` for how a client applies, which documents are needed or how a process works, and led with the article. In suite run `4KBam00000028HdGAI`, the commercial loan apply case scored 2: the reply said the articles did not cover applying and asked which loan type.
- **Change in v66 (`Product_Questions` instructions only):** the rule covers only which documents are needed or how a process works. When an article covers the question, the reply leads with it and cites the title and article number. When no article covers it, the reply answers from the brochure and does not mention the articles. The reply does not ask which product the banker means when the question or conversation already names one:
  > If the question is which documents are needed or how a process works, always call SearchKnowledgeArticles with the key words of the question, even when the action's answer already covers it. If an article covers it, lead with the article's answer and cite it as title and article number, then add details from the action's answer only where they add to the article. If no article covers it, answer from the action's answer and do not mention the articles. Do not ask which product the banker means when the question or the conversation already names one.
- **Suite:** the mortgage case no longer sets `expectedTopic`, because both `GeneralFAQ` and `Product_Questions` search the articles. The suite now has five expected topic and action assertion failures.
- **Authoring previews (live actions, validate passed):**
  - Mortgage: 3 of 3 previews went to `Product_Questions`, searched the articles and cited 000001391.
  - HELOC: the answer gave 6.99%.
  - CD: 4.25% came before 4.45%.
  - Single-turn Business Term Loan apply: no reply asked which product. 1 of 3 replies opened by saying the articles do not cover it.
  - Two-turn apply ("Do we offer commercial loans?" then "How can she apply?"): it went `GeneralFAQ` → `Data360Search`, which did not change in v66. 1 of 2 previews asked which type of commercial loan.
- **Published v66 (active 2026-12-15).** v64 is the rollback. The suite is pinned to `subjectVersion: v66`.
- **Three pinned runs** (`4KBam00000028JFGAY`, `28KrGAI`, `28MTGAY`): `output_validation` passed 27 of 27.
  - **Mortgage:** scored 5 in all three runs. It went to `GeneralFAQ`, called `SearchKnowledgeArticles` and cited 000001391.
  - **Apply:** scored 5 in all three runs. Two went to `Product_Questions`, one to `Data360Search`.
  - **Scores below 5 in `28MTGAY`:**
    - The overdraft answer scored 4 because the judge marked down extra detail and an offer to compare fees.
    - The CD answer scored 3, but the judge was wrong. The answer gave 4.25% and 4.35% first, and described the campaign in the past tense ("offered", "was set").
  - **Topic and action assertions:** the five expected failures were the only ones.
- **Tenth suite case (2026-12-15):** "How can she apply?" after a turn-1 answer that lists several commercial loans. In preview, this turn goes `GeneralFAQ` → `Data360Search`, and 2 of 6 v66 previews ended by asking which type of commercial loan. The suite's router re-routes the turn whatever topic the history names, so the case leaves the topic blank and expects only `SearchKnowledgeArticles`. In v66 run `4KBam00000028PhGAI`, it went to `Product_Questions`, which also ended by asking about a loan type ("Does she have a specific loan type or business need in mind?"); it scored 4. v66's no-clarification rule in `Product_Questions` covers only a single named product.

## Update: no "which product or type" question when one is named (2026-12-15, shipped as v67)

- **Problem:** in v66, 2 of 6 two-turn apply previews ("Do we offer commercial loans?" then "How can she apply?") went `GeneralFAQ` → `Data360Search` and ended by asking which type of commercial loan. In v66 suite run `4KBam00000028PhGAI`, `Product_Questions` ended the tenth case with "Does she have a specific loan type or business need in mind?". v66's rule covered only a single named product.
- **Change in v67:** `Product_Questions` and `Data360Search` both get the same rule. In `Product_Questions` it replaces the v66 sentence:
  > When the question or the conversation already names a product or a kind of product, such as commercial loans, answer for it and do not ask which product or type the banker means, including at the end of your answer. If the answer differs by product, say so in the answer.
- **Authoring previews (live actions, validate passed):**
  - Two-turn apply: 4 of 5 went `GeneralFAQ` → `Data360Search`, and none asked which type. In the fifth, the router answered alone with no subagent and asked which type of commercial loan; no rule covers that path.
  - Single-turn apply ("How can a client apply for a commercial loan?"): 3 of 3 went to `GeneralFAQ`, 2 then to `Data360Search`. None asked which type.
  - HELOC 6.99%, CD 4.25%/4.35% before 4.45% in the past tense, mortgage cites 000001391, overdraft cites 000001376.
- **Published v67 (active 2026-12-15).** v66 is the rollback. The suite is pinned to `subjectVersion: v67`.
- **Three pinned runs** (`4KBam00000028RJGAY`, `28SvGAI`, `28UXGAY`): `output_validation` passed 30 of 30. Topic and action assertions failed only on the six expected cases.
  - **Scores of 3, checked against the answers:**
    - Run 2, CD (case 9): judge error. The answer gave 4.25% and 4.35% first and described the campaign in the past tense ("offered", "applied").
    - Run 2, apply (case 5): judge error in substance. The answer gave the Commercial Desk phone number and client portal and asked no question; the judge wanted the brochures cited.
    - Run 1, apply (case 5): real. `Product_Questions` ended with "Which commercial loan type is she considering—term loan, commercial real estate, equipment, or SBA?"
  - **Score of 4 with the same question:** run 1, case 4 ended with "Which type of commercial financing is she considering?"
  - HELOC scored 4 in run 1 for extra detail; it gave 6.99%. Everything else scored 5.
- **Against the done bar:** v67 does not fully pass. The apply cases routed to `Product_Questions` still ended with a type question in 2 of 6 case runs (1 in 3), so case 5 has a real 3. There is no HELOC, CD, mortgage or overdraft regression, and v67 is no worse than v66 on the apply cases. The likely source, not yet confirmed with a trace, is the brochure prompt's "Always end with a brief, friendly closing line inviting follow-up questions", which the model turns into a which-type question that `Product_Questions` repeats.

## Update: end Product_Questions replies with the brochure's closing line (2026-12-15, shipped as v68)

- **Problem:** in the v67 suite runs, `Product_Questions` ended 2 of 6 apply answers with a which-type question ("Which commercial loan type is she considering?"), so case 5 scored a real 3. The brochure prompt is not the source: 12 direct calls to `Product_Feature_Brochure` version 21 with apply questions returned no question at all, each ending with a closing line such as "Feel free to reach out with any additional questions". `Product_Questions` added the question after the brochure answer, so prompt version 22 was not written.
- **Change in v68 (`Product_Questions` instructions only):** a new line after the v67 rule:
  > End your reply with the action's closing line, the sentence that invites follow-up questions. Never end your reply with a question, and do not add a question after that closing line.
- **Authoring previews (live actions, validate passed):** all 7 replies routed to `Product_Questions` (two-turn and single-turn apply, HELOC, CD, mortgage, overdraft) ended with the brochure's closing line and no question. HELOC gave 6.99%, CD gave 4.25% before 4.45%, mortgage cited 000001391 and overdraft cited 000001376.
- **Published v68 (active 2026-12-15).** v67 is the rollback. The suite is pinned to `subjectVersion: v68`.
- **Three pinned runs** (`4KBam00000028W9GAI`, `28XlGAI`, `28ZNGAY`): `output_validation` passed 30 of 30, with 29 scores of 5. The CD case scored 4 once: the judge wanted the answer to say outright that the promotion has ended. Topic and action assertions failed only on the six expected cases. Neither apply case ended with a question in any run; case 4 went to `Product_Questions` and case 5 to `Data360Search` in all three.
- **Against the done bar:** v68 passes. Every case scored at least 4 in all three runs, there were no scores of 3 or below to check, and there was no HELOC, CD, mortgage or overdraft regression.
- **Known behavior, not a new version:**
  - When the router answers the two-turn apply case alone with no subagent (2 of 3 commercial-loan previews in v68, 1 of 5 in v67), its reply can end with an offer such as "Would you like me to help you draft an email to a client with this information?" or "Would you like me to search our knowledge articles for application steps?". No subagent rule covers the router's own replies, and the suite never routed this case to the router alone.
  - `Data360Search` ended 1 of 4 v68 preview replies with an offer ("Would you like the required document checklist?"). It is an offer, not a which-type question.
