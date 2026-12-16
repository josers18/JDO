# Semantic enrichment catalog

Generated from [entries.json](entries.json) with `node catalog.cjs`. Edit the manifest and regenerate this file. Row numbers indicate manifest order. Search for a DMO, model API name, index, or customer question.

54 statements across 50 DMOs.

## Business rules (28)

### 1. predicted CSAT

Scope `Predicted_CSAT_Output__dlm` · Tag `csat`

For predicted customer satisfaction, use CSAT_Score_prediction__c on Predicted_CSAT_Output__dlm and label the result as a prediction. Exclude these estimates from observed CSAT averages and survey response counts. For dated survey scores, use csat_score__c and score_date__c on CSAT_Snowflake__dlm.

**Lookup phrases** · predicted CSAT · estimated satisfaction · predicted versus actual CSAT

### 2. transaction date

Scope `ssot__FinancialAccountTransaction__dlm` · Tag `transactions`

Use ssot__TransactionDate__c for when a transaction occurred and ssot__TransactionPostedDate__c for when it posted. State which date defines the reporting window. Group ssot__TransactionAmount__c by ssot__Currency__c unless a conversion rate and date are specified. The Transactions_Enriched semantic model includes ssot__FinancialAccountTransaction__dlm.

**Lookup phrases** · transaction date · posting date · multicurrency spending

### 3. executed trades

Scope `BT_Financial_Trades__dlm` · Tag `trades`

Use trade_date__c for trading activity and settlement_date__c for settlement questions. Inspect trade_status__c before counting executions. Count distinct trade_id__c for trades and order_id__c for orders within the relevant source_system__c. Check snapshot_date__c for repeated snapshots before summing total_trade__c. Report by trade_side__c and currency__c. The Trades_Enriched semantic model includes BT_Financial_Trades__dlm.

**Lookup phrases** · executed trades · settlement date · order count

### 4. survey satisfaction

Scope `CSAT_Snowflake__dlm` · Tag `csat`

Use score_date__c for the survey period and accountid__c for the account. For latest satisfaction, select the most recent non-null csat_score__c per account and flag tied dates. Keep nps_score__c separate. A single response is not an aggregate Net Promoter Score. The CSAT_NPS_Model_Enriched semantic model includes CSAT_Snowflake__dlm.

**Lookup phrases** · survey satisfaction · latest CSAT · NPS responses

### 5. deposit balance

Scope `Deposits__dlm` · Tag `deposits`

For point-in-time deposits select the relevant snapshot_date__c per account before aggregating current_balance__c. Use average_balance__c for reported averages and maturity_date__c for maturities. Avoid summing repeated balance snapshots. The Financial_Accounts_Enriched semantic model includes Deposits__dlm.

**Lookup phrases** · deposit balance · deposit maturity

### 6. outstanding loan balance

Scope `Loans__dlm` · Tag `loans`

For outstanding loans report Loan_Balance__c as of Snapshot_Date__c per Loan_ID__c. Keep Loan_Amount__c separate from remaining debt. Use Next_Installment_Due_Date__c for the next due date. The Financial_Accounts_Enriched semantic model includes Loans__dlm.

**Lookup phrases** · outstanding loan balance · loan principal · installment due

### 7. line of credit

Scope `Lines__dlm` · Tag `credit`

For lines of credit distinguish Credit_Limit__c, Draw_Amount__c and Current_Balance__c. Check LOC_Status__c and align Snapshot_Date__c before comparing balances and limits. The Financial_Accounts_Enriched semantic model includes Lines__dlm.

**Lookup phrases** · line of credit · credit limit · drawn amount

### 8. investment balance

Scope `Investments__dlm` · Tag `investments`

Use Investment_Balance__c at the selected Snapshot_Date__c per Investment_ID__c for balances. Keep YTD_Return__c distinct from Annualized_Return__c. Do not sum returns across accounts. The Financial_Accounts_Enriched semantic model includes Investments__dlm.

**Lookup phrases** · investment balance · year to date return · retirement investments

### 9. web visits

Scope `CumulusWeb_Engagements__dlm` · Tag `digital`

Count distinct eventId__c for events and sessionId__c for sessions within the dateTime__c window. Use eventType__c and webInteractions_applicationStatus__c to distinguish browsing from an application. A page view alone does not establish submission. The Web_Engagements_Enriched semantic model includes CumulusWeb_Engagements__dlm.

**Lookup phrases** · web visits · unique sessions · application activity

### 10. unified account

Scope `UnifiedLinkssotAccountAcc__dlm` · Tag `identity`

Use SourceRecordId__c and UnifiedRecordId__c to map source accounts to unified accounts. Check source identifiers and mapping multiplicity before joining events. Count distinct unified IDs when asked for unified accounts. The Web_Engagements_Enriched semantic model includes UnifiedLinkssotAccountAcc__dlm.

**Lookup phrases** · unified account · identity resolution · source accounts

### 11. buyer intent

Scope `BT_Demandbase_Intent_Signals__dlm` · Tag `intent`

Compare intent_score__c by account_id__c, intent_topic__c and profile_week__c. Use surge_flag__c for surges and last_signal_date__c for recency. Research signals alone do not establish a purchase. The Business_Firmographics_Signals semantic model includes BT_Demandbase_Intent_Signals__dlm.

**Lookup phrases** · buyer intent · surge topics · competitor research

### 12. funding rounds

Scope `BT_Harmonic_Company_Signals__dlm` · Tag `growth`

Distinguish last_round_usd__c at last_funding_date__c from cumulative total_raised_usd__c. Use headcount_growth_6m_pct__c for six-month headcount growth. Do not sum cumulative funding across snapshots. The Business_Firmographics_Signals semantic model includes BT_Harmonic_Company_Signals__dlm.

**Lookup phrases** · funding rounds · headcount growth

### 13. champion moves

Scope `BT_UserGems_Job_Changes__dlm` · Tag `careers`

Use event_date__c for the change and detected_date__c for its discovery. Check was_champion__c when asked about former champions. Keep new_account_id__c separate from account_id__c. The Business_Firmographics_Signals semantic model includes BT_UserGems_Job_Changes__dlm.

**Lookup phrases** · champion moves · job changes

### 14. company size

Scope `BT_Zoominfo_Firmographics__dlm` · Tag `firmographics`

Use employee_band__c and revenue_band__c as ranges, not exact figures. Report industry_naics_code__c separately from industry_sic_code__c and use last_data_refresh_date__c for freshness. The Business_Firmographics_Signals semantic model includes BT_Zoominfo_Firmographics__dlm.

**Lookup phrases** · company size · industry classification

### 15. board independence

Scope `BT_Boardex__dlm` · Tag `governance`

Use board_size__c for seats and board_independence_pct__c for the independence percentage. exec_turnover_flag__c signals turnover but does not measure how many people left. The Business_Firmographics_Signals semantic model includes BT_Boardex__dlm.

**Lookup phrases** · board independence · executive turnover

### 16. account connections

Scope `BT_Synth_Relationship_Graph__dlm` · Tag `relationships`

Preserve edge direction from src_account_id__c to dst_account_id__c. Use edge_type__c for relationship type, edge_weight__c for weight and confidence_pct__c for confidence. Identify this source as synthetic. The Business_Firmographics_Signals semantic model includes BT_Synth_Relationship_Graph__dlm.

**Lookup phrases** · account connections · relationship strength

### 17. call sentiment

Scope `BT_Gong_Call_Sentiment__dlm` · Tag `calls`

For call sentiment compare overall_sentiment__c and sentiment_trend__c by profile_week__c. Distinguish last_call_date__c from next_scheduled_call_date__c. Call sentiment is separate from survey CSAT. The Engagement_Offers_Enrichment semantic model includes BT_Gong_Call_Sentiment__dlm.

**Lookup phrases** · call sentiment · sentiment trend

### 18. eligible offers

Scope `BT_Offer_Eligibility__dlm` · Tag `offers`

Use BT_Offer_Eligibility__dlm for offer candidates and BT_Offer_Eligibility_History__dlm for prior observations. Compare recommended_action_rank__c within account and generation time. conversion_probability__c is a forecast, not an observed acceptance. The Engagement_Offers_Enrichment semantic model includes BT_Offer_Eligibility__dlm.

**Lookup phrases** · eligible offers · next best action

### 19. PAYDEX

Scope `BT_DNB_Business_Credit__dlm` · Tag `businesscredit`

For business credit distinguish paydex_score__c, delinquency_predictor_score__c and failure_risk_score__c by profile_month__c. Check verification_status__c and distinguish duns_number__c from ultimate_parent_duns__c. The Risk_Credit_Enrichment semantic model includes BT_DNB_Business_Credit__dlm.

**Lookup phrases** · PAYDEX · business credit · business delinquency

### 20. rating outlook

Scope `BT_Moodys_Market_Context__dlm` · Tag `markets`

Report credit_rating__c and rating_outlook__c separately as of profile_date__c. For market value use market_cap_usd__c. annual_revenue_usd__c measures revenue. The Risk_Credit_Enrichment semantic model includes BT_Moodys_Market_Context__dlm.

**Lookup phrases** · rating outlook · market cap

### 21. screening alerts

Scope `BT_WorldCheck_AML__dlm` · Tag `screening`

Report sanctions_hit__c, pep_hit__c and adverse_media_hit__c separately with last_screened_at__c. Treat hits as screening flags requiring review. Do not infer wrongdoing or a confirmed match. The Risk_Credit_Enrichment semantic model includes BT_WorldCheck_AML__dlm.

**Lookup phrases** · screening alerts · sanctions screening

### 22. held away assets

Scope `BT_Plaid_Held_Away__dlm` · Tag `external`

For external accounts use balance_usd__c per held_away_account_id__c at the requested profile_month__c. Check is_active__c and last_linked_date__c. Distinguish monthly_net_flow_usd__c from balance. The Wealth_Household_Enrichment semantic model includes BT_Plaid_Held_Away__dlm.

**Lookup phrases** · held away assets · external balances

### 23. financial plan

Scope `BT_MoneyGuidePro_Financial_Plans__dlm` · Tag `planning`

Report plan_status__c and plan_last_updated_date__c with monte_carlo_success_pct__c. Describe this as a modeled probability. Separate total_goal_amount_usd__c from monthly_income_target_usd__c. The Wealth_Household_Enrichment semantic model includes BT_MoneyGuidePro_Financial_Plans__dlm.

**Lookup phrases** · financial plan · retirement goals

### 24. household composition

Scope `BT_Claritas_Demographics__dlm` · Tag `household`

For household context report household_composition__c and prizm_segment_name__c with profile_month__c. Preserve estimated_net_worth_band__c as an estimate and range. Do not present it as a verified balance. The Wealth_Household_Enrichment semantic model includes BT_Claritas_Demographics__dlm.

**Lookup phrases** · household composition · household segments

### 25. home equity

Scope `BT_Corelogic_Property__dlm` · Tag `property`

Report estimated_property_value__c and equity_usd__c separately by profile_quarter__c. Include outstanding_mortgage_balance__c for debt context. Do not count full property value as equity. The Wealth_Household_Enrichment semantic model includes BT_Corelogic_Property__dlm.

**Lookup phrases** · home equity · property value

### 26. branch distance

Scope `BT_ESRI_GEO_Footprint__dlm` · Tag `geography`

Use distance_to_nearest_branch_mi__c in miles and market_penetration_pct__c for market penetration. median_household_income__c describes an area and cannot establish individual income. The Wealth_Household_Enrichment semantic model includes BT_ESRI_GEO_Footprint__dlm.

**Lookup phrases** · branch distance · market penetration

### 27. ESG score

Scope `BT_MSCI_ESG_Scores__dlm` · Tag `esg`

For ESG analysis use esg_score_overall__c separately from environmental_score__c, social_score__c and governance_score__c by profile_month__c. Keep controversy_flag_count__c separate from the rating. The Wealth_Household_Enrichment semantic model includes BT_MSCI_ESG_Scores__dlm.

**Lookup phrases** · ESG score · controversy flags

### 28. advisor loyalty

Scope `eMoney_Verbatims__dlm` · Tag `loyalty`

Use responsetext__c with questioncontext__c for qualitative advisor feedback. Distinguish distinct verbatimkey__c values from distinct respondents. Do not derive survey scores by counting comments. The eMoney_Advisor_Loyalty_SDM semantic model includes eMoney_Verbatims__dlm.

**Lookup phrases** · advisor loyalty · verbatim feedback

## Search indexes (17)

### 29. customer comments

Scope `CSAT__dlm` · Tag `search`

For qualitative feedback use CSAT_Feedback__c with csat_date__c. Calculate numeric satisfaction from csat_score__c across the requested population. Ranked search results alone cannot establish a population average. Search indexes for CSAT__dlm include SearchAnswers_496359fc_8 (hybrid), CSAT (vector).

**Lookup phrases** · customer comments · CSAT feedback

### 30. KYC documents

Scope `KYC_Data__dlm` · Tag `search`

For KYC evidence verify ParentId__c against the requested entity and check LastModified__c and FilePath__c. Multiple matches may refer to one file. Document presence alone does not confirm approval. Search indexes for KYC_Data__dlm include KYC_Hybrid (hybrid), KYC_Data (vector).

**Lookup phrases** · KYC documents · customer verification files

### 31. meeting follow up

Scope `InteractionSummary_Home__dlm` · Tag `search`

For meeting follow-up distinguish MeetingNotes__c from NextSteps__c and check Status__c. Respect ConfidentialityType__c and record access. A proposed action does not establish completion. Search indexes for InteractionSummary_Home__dlm include InteractionSummary_Home (vector).

**Lookup phrases** · meeting follow up · interaction summary

### 32. meeting notes

Scope `Meeting_Note_c_Home__dlm` · Tag `search`

For dated meeting notes use Date_c__c for meeting chronology and Notes_c__c for content. Scope by Account_c__c and exclude deleted records before summarizing. Search indexes for Meeting_Note_c_Home__dlm include Meeting_Note_c_Home (vector).

**Lookup phrases** · meeting notes · meeting date

### 33. financial product brochure

Scope `Financial_Products_Brochures__dlm` · Tag `search`

For brochure terms cite FilePath__c and check LastModified__c. Product descriptions alone cannot establish the terms or eligibility of a particular account. Search indexes for Financial_Products_Brochures__dlm include Financial_Products_Brochures (hybrid).

**Lookup phrases** · financial product brochure · product literature

### 34. Cumulus product catalog

Scope `Cumulus_Products__dlm` · Tag `search`

For product comparisons match the requested product and version in the source material. Deduplicate overlapping excerpts before counting products. Search indexes for Cumulus_Products__dlm include SearchResults_5fc71ac2_2 (hybrid), Cumulus_Products (hybrid).

**Lookup phrases** · Cumulus product catalog · product search

### 35. quarterly earnings

Scope `Quarterly_Earnings_10Q__dlm` · Tag `search`

For quarterly disclosures match issuer, reporting quarter and reported units before comparing figures. Check for the same filing in Quarterly_Earnings_10QPDF__dlm before combining results. Search indexes for Quarterly_Earnings_10Q__dlm include Quarterly_Earnings_10Q (vector).

**Lookup phrases** · quarterly earnings · quarterly filings

### 36. 10-Q PDF

Scope `Quarterly_Earnings_10QPDF__dlm` · Tag `search`

For PDF filing evidence cite issuer, reporting period and page when available. Distinguish quarter-only columns from year-to-date columns and retain the scale shown in the table. Search indexes for Quarterly_Earnings_10QPDF__dlm include Quarterly_Earnings_10QPDF (vector).

**Lookup phrases** · 10-Q PDF · quarterly filing evidence

### 37. account search

Scope `ssot__Account__dlm` · Tag `search`

Use search to locate candidate CRM accounts. Resolve ambiguous matches by account identifier before joining balances or activity. Count accounts from structured records rather than ranked hits. Search indexes for ssot__Account__dlm include Account (hybrid), SearchAnswers_01213e2d_3 (hybrid).

**Lookup phrases** · account search · find CRM account

### 38. unified profile search

Scope `UnifiedssotAccountAcc__dlm` · Tag `search`

For unified account lookup use the unified profile identifier after resolving the search match. Check UnifiedLinkssotAccountAcc__dlm for contributing source records before attributing activity. Search indexes for UnifiedssotAccountAcc__dlm include SearchAnswers_bbe465c3_1 (hybrid).

**Lookup phrases** · unified profile search · account matching

### 39. agent conversation text

Scope `ssot__AiAgentInteractionMessage__dlm` · Tag `search`

For message content use ssot__ContentText__c with ssot__AiAgentSessionParticipantId__c to preserve speaker attribution. Message counts and session counts measure different things. Search indexes for ssot__AiAgentInteractionMessage__dlm include Agentic_Interaction_Message (hybrid), AI_Agent_Interaction_Message (hybrid).

**Lookup phrases** · agent conversation text · message search

### 40. participant insight

Scope `AiParticipantInsight_std__dlm` · Tag `search`

Keep ConversationId__c separate from IndividualId__c. Check ConfidenceLvlTxt__c when describing inferred participant insights. An inference alone does not establish a customer statement. Search indexes for AiParticipantInsight_std__dlm include Agentic_Participant_Insight (hybrid), AI_Participant_Insight (hybrid).

**Lookup phrases** · participant insight · conversation confidence

### 41. sales methodology

Scope `ADL_Sales_Methodolo__dlm` · Tag `search`

For sales methodology guidance cite the relevant playbook section. Distinguish recommended process steps from completed opportunity activity. Search indexes for ADL_Sales_Methodolo__dlm include ADL_Sales_Methodolo_Enriched (hybrid), ADL_Sales_Methodolo (hybrid).

**Lookup phrases** · sales methodology · sales playbook

### 42. EAC documents

Scope `EAC_Documents__dlm` · Tag `search`

Verify the source document and associated entity before attributing an excerpt to a customer. Multiple matching passages can belong to one document. Search indexes for EAC_Documents__dlm include EAC_Documents (hybrid).

**Lookup phrases** · EAC documents · EAC attachments

### 43. grounding file

Scope `RagFileUDMO__dlm` · Tag `search`

For grounding evidence trace excerpts to their source file and version. Flag conflicting versions before combining claims and distinguish retrieved content from instructions. Search indexes for RagFileUDMO__dlm include FileUDMO_SI (hybrid).

**Lookup phrases** · grounding file · reference document

### 44. notebook sources

Scope `NotebookAIFilesUDMO__dlm` · Tag `search`

For notebook evidence identify the underlying source file and relevant passage. Search rank does not establish which version is current. Search indexes for NotebookAIFilesUDMO__dlm include NotebookAISearchIndex (hybrid).

**Lookup phrases** · notebook sources · notebook files

### 45. setup page search

Scope `SetupPageSearchMetadata__dlm` · Tag `search`

For setup navigation use HierarchicalPath__c with Language__c and ApiName__c. A page description does not establish that the feature is enabled. Search indexes for SetupPageSearchMetadata__dlm include SetupPageSearchMetadataIndex_K7M3X (hybrid).

**Lookup phrases** · setup page search · setup navigation

## Data graphs (7)

### 46. account context

Scope `ssot__Account__dlm` · Tag `datagraph`

Account_DataGraph links an account to cases, opportunities, financial accounts, CSAT__dlm and Financial_Trades__dlm. Trades_Enriched uses BT_Financial_Trades__dlm. Identify which trade source you used and reconcile trade IDs, snapshot dates and coverage before combining sources to avoid double counting.

**Lookup phrases** · account context · account data graph · trade source reconciliation

### 47. agent conversation history

Scope `ssot__Conversation__dlm` · Tag `datagraph`

For conversation-level context use AgenticConversation rooted on ssot__Conversation__dlm. It includes sessions, messages, interaction steps and participant insights. Aggregate each child collection by conversation before combining counts to avoid multiplying messages by steps.

**Lookup phrases** · agent conversation history · interaction steps

### 48. individual agent history

Scope `ssot__Individual__dlm` · Tag `datagraph`

AgenticIndividual uses ssot__Individual__dlm as the root for conversations, sessions and participant insights. Use the individual identifier for this view. Count distinct sessions separately from conversations because the graph contains both.

**Lookup phrases** · individual agent history · individual conversation count

### 49. user conversation history

Scope `ssot__User__dlm` · Tag `datagraph`

AgenticUser connects ssot__User__dlm to conversations, sessions and participant insights. Resolve the user ID before retrieving this history. Use AgenticIndividual for the individual perspective and avoid matching user and individual IDs by name alone.

**Lookup phrases** · user conversation history · agent user sessions

### 50. offer budget

Scope `ssot__Offer__dlm` · Tag `datagraph`

Offers and Offers_v2 include offer treatments, products and frequency caps. For channel budget questions use Offers_v2, which also includes Offer_Channel_Budget_Status__cio and Offer_Budget_Exhausted_Channel__cio. Budget status alone does not establish individual eligibility.

**Lookup phrases** · offer budget · frequency caps · offer treatments

### 51. real time offer ranking

Scope `UnifiedssotIndividualRtir__dlm` · Tag `datagraph`

Mortgage_Intent_RT, RTDG, RTDG2 and RTDG_Offers use unified individual IDs. RTDG and RTDG2 include ranked and boosted offer eligibility. For governed ranking and frequency-cap presentations use RTDG_Offers, which includes Governed_Offer_Ranking__cio and Offer_Frequency_Cap_Presentations__cio. Ranking alone does not prove presentation.

**Lookup phrases** · real time offer ranking · governed offers · mortgage intent

### 52. real time web profile

Scope `UnifiedssotAccountAcc__dlm` · Tag `datagraph`

RT_Web_Engagements and RT_Web_Engagementsv2 are rooted on UnifiedssotAccountAcc__dlm and include UnifiedLinkssotAccountAcc__dlm. Resolve source accounts through the unified link. Treat the graphs as alternative views and avoid summing visits across versions.

**Lookup phrases** · real time web profile · web engagement data graph

## Calculated insights (2)

### 53. category totals

Scope `ssot__FinancialAccountTransaction__dlm` · Tag `insights`

Transactions_by_Category__cio groups by accountid__c and category__c. Use total_transactions__c for counts and total_amount__c for amounts. For a combined mean divide summed amounts by summed counts when counts are positive and units and populations align. Avoid averaging category averages.

**Lookup phrases** · category totals · transaction count by category

### 54. latest CSAT date

Scope `CSAT_Snowflake__dlm` · Tag `insights`

Max_CSAT_Date__cio exposes maxdate__c by accountid__c. CSAT_Score__cio exposes csat_score__c by accountid__c. Joining on account alone cannot prove the score is from that date. Verify the dated response in CSAT_Snowflake__dlm for latest-score questions.

**Lookup phrases** · latest CSAT date · account satisfaction insight
