"""Source table: which enrichment DMOs feed which model."""
from dataclasses import dataclass

ALL_SEGMENTS = ("Person", "Business", "Household")
LATEST_FNS = ("SUM", "AVG", "COUNT_DISTINCT", "COUNT_TRUE")


@dataclass(frozen=True)
class LatestMetric:
    field: str  # DMO column; drives the Latest_<Metric>_clc apiName
    fn: str     # one of LATEST_FNS


@dataclass(frozen=True)
class Source:
    name: str                          # object apiName and field-apiName prefix (unique per model)
    model: str
    dmo: str
    key: str                           # DMO column the snapshot is grouped by (account id, zip, src_/dst_ id)
    date: str | None                   # DMO column holding the snapshot date (None for event sources)
    latest_metrics: tuple = ()         # tuple[LatestMetric, ...]
    applies_to: tuple = ALL_SEGMENTS   # account segments the source covers
    event: bool = False                # event streams keep raw measures only
    label: str = ""                    # object label (defaults to name)
    description: str = ""              # object description for agents
    join_field: str = "Account_Id"     # Account dimension apiName joined to `key`
    per_account_type: bool = False     # all-segment source whose values are per account type (see coverage_lines)
    latest_suffix: str = ""            # keeps Latest_<Metric>_<suffix>_clc unique when two sources share a DMO
    count_field: str = ""              # event sources: DMO column counted (COUNTD) as <name>_Count_clc
    count_label: str = ""              # label of that count, e.g. "Job Change Events"


LM = LatestMetric

SOURCES: dict[str, Source] = {s.name: s for s in (
    Source("MoneyGuidePro", "Wealth_Household_Enrichment", "BT_MoneyGuidePro_Financial_Plans__dlm",
           "account_id__c", "profile_month__c",
           (LM("total_goal_amount_usd__c", "SUM"), LM("monthly_income_target_usd__c", "SUM"),
            LM("monte_carlo_success_pct__c", "AVG")),
           label="MoneyGuidePro",
           description="MoneyGuidePro financial plans: goals, income targets and Monte Carlo success per account, "
                       "one snapshot per month. Use the Latest measures for current values."),
    Source("PlaidHeldAway", "Wealth_Household_Enrichment", "BT_Plaid_Held_Away__dlm",
           "account_id__c", "profile_month__c",
           (LM("balance_usd__c", "SUM"), LM("monthly_net_flow_usd__c", "SUM"),
            LM("held_away_account_id__c", "COUNT_DISTINCT"), LM("is_active__c", "COUNT_TRUE")),
           applies_to=("Business", "Person"), label="Plaid Held Away",
           description="Assets held at other institutions (Plaid held-away accounts), one row per held-away account "
                       "per month. Business and Person accounts only; households have no Plaid data."),
    Source("MSCI", "Wealth_Household_Enrichment", "BT_MSCI_ESG_Scores__dlm",
           "account_id__c", "profile_month__c",
           (LM("esg_score_overall__c", "AVG"), LM("environmental_score__c", "AVG"),
            LM("controversy_flag_count__c", "SUM"), LM("account_id__c", "COUNT_DISTINCT")),
           label="MSCI ESG",
           description="MSCI ESG scores and ratings per account, one snapshot per month. Group by MSCI ESG Rating "
                       "with Is Latest MSCI ESG Snapshot = true for the current rating distribution."),
    Source("Claritas", "Wealth_Household_Enrichment", "BT_Claritas_Demographics__dlm",
           "account_id__c", "profile_month__c",
           (LM("wealth_propensity_score__c", "AVG"), LM("investment_propensity_score__c", "AVG"),
            LM("mortgage_propensity_score__c", "AVG")),
           label="Claritas",
           description="Claritas demographics, PRIZM segments and propensity scores per account, one snapshot per month."),
    Source("CoreLogic", "Wealth_Household_Enrichment", "BT_Corelogic_Property__dlm",
           "account_id__c", "profile_quarter__c",
           (LM("estimated_property_value__c", "SUM"), LM("equity_usd__c", "SUM"),
            LM("heloc_opportunity_score__c", "AVG"), LM("is_owner__c", "COUNT_TRUE")),
           applies_to=("Person",), label="CoreLogic",
           description="CoreLogic property value, equity, mortgage and risk per person, one snapshot per quarter. "
                       "Person accounts only; businesses and households have no CoreLogic data."),
    Source("EsriBilling", "Wealth_Household_Enrichment", "BT_ESRI_GEO_Footprint__dlm",
           "branch_zip__c", "profile_month__c",
           (LM("wealth_index__c", "AVG"), LM("median_household_income__c", "AVG"),
            LM("market_penetration_pct__c", "AVG")),
           label="Esri (billing zip)", join_field="Billing_Postal_Code", latest_suffix="Billing",
           description="Esri geography profile per zip code, joined to the account's billing postal code. "
                       "Zip-level data, not account-level."),
    Source("EsriMailing", "Wealth_Household_Enrichment", "BT_ESRI_GEO_Footprint__dlm",
           "branch_zip__c", "profile_month__c",
           (LM("wealth_index__c", "AVG"), LM("median_household_income__c", "AVG"),
            LM("market_penetration_pct__c", "AVG")),
           label="Esri (mailing zip)", join_field="Mailing_Postal_Code", latest_suffix="Mailing",
           description="Esri geography profile per zip code, joined to the person's mailing postal code. "
                       "Zip-level data, not account-level."),
    Source("WorldCheck", "Risk_Credit_Enrichment", "BT_WorldCheck_AML__dlm",
           "account_id__c", "profile_date__c",
           (LM("sanctions_hit__c", "COUNT_TRUE"), LM("pep_hit__c", "COUNT_TRUE"),
            LM("adverse_media_hit__c", "COUNT_TRUE")),
           label="WorldCheck AML", per_account_type=True,
           description="WorldCheck AML screening per account, one snapshot per day: sanctions, PEP and adverse media "
                       "hits, risk rating and jurisdiction. Use the Latest measures for current hits."),
    Source("DNB", "Risk_Credit_Enrichment", "BT_DNB_Business_Credit__dlm",
           "account_id__c", "profile_month__c",
           (LM("paydex_score__c", "AVG"), LM("composite_risk_score__c", "AVG"), LM("failure_risk_score__c", "AVG"),
            LM("delinquency_predictor_score__c", "AVG"), LM("average_days_beyond_terms__c", "AVG"),
            LM("account_id__c", "COUNT_DISTINCT")),
           label="D&B", per_account_type=True,
           description="Dun & Bradstreet business credit per account, one snapshot per month: Paydex, risk scores, "
                       "D&B rating and financial strength. Group by D&B Rating with the latest flag for current ratings."),
    Source("Moodys", "Risk_Credit_Enrichment", "BT_Moodys_Market_Context__dlm",
           "account_id__c", "profile_date__c",
           (LM("market_cap_usd__c", "AVG"), LM("annual_revenue_usd__c", "SUM"), LM("employee_count__c", "SUM"),
            LM("daily_volatility_pct__c", "AVG"), LM("rating_agency_flag_count__c", "SUM")),
           label="Moody's", per_account_type=True,
           description="Moody's market context per account, one snapshot per day: market cap, revenue, volatility, "
                       "credit rating and outlook. Use the Latest measures for current values."),
    Source("Zoominfo", "Business_Firmographics_Signals", "BT_Zoominfo_Firmographics__dlm",
           "account_id__c", "profile_month__c",
           (LM("linkedin_followers__c", "SUM"),),
           label="ZoomInfo", per_account_type=True,
           description="ZoomInfo firmographics per account, one snapshot per month: industry, headcount band, revenue "
                       "band, headquarters, tech stack and LinkedIn followers. Use the Latest measures for current values."),
    Source("Harmonic", "Business_Firmographics_Signals", "BT_Harmonic_Company_Signals__dlm",
           "account_id__c", "profile_month__c",
           (LM("traction_score__c", "AVG"), LM("headcount__c", "SUM"), LM("total_raised_usd__c", "SUM"),
            LM("est_runway_months__c", "AVG"), LM("headcount_growth_6m_pct__c", "AVG"),
            LM("open_job_postings__c", "SUM"), LM("recently_funded_flag__c", "COUNT_TRUE")),
           applies_to=("Business",), label="Harmonic",
           description="Harmonic company signals for startups, one snapshot per month: funding, headcount, traction "
                       "and job postings. Mostly Business accounts, low coverage. Use the Latest measures."),
    Source("BoardEx", "Business_Firmographics_Signals", "BT_Boardex__dlm",
           "account_id__c", "profile_month__c",
           (LM("board_size__c", "AVG"), LM("board_independence_pct__c", "AVG"), LM("women_board_pct__c", "AVG"),
            LM("interlock_count__c", "AVG"), LM("ceo_tenure_years__c", "AVG"), LM("exec_turnover_flag__c", "COUNT_TRUE")),
           label="BoardEx", per_account_type=True,
           description="BoardEx board and governance data per account, one snapshot per month. Values are per account "
                       "type (a person's board size differs from a business's). Use the Latest measures for current values."),
    Source("UserGems", "Business_Firmographics_Signals", "BT_UserGems_Job_Changes__dlm",
           "account_id__c", None, (), applies_to=("Business",), event=True, label="UserGems",
           count_field="event_id__c", count_label="Job Change Events",
           description="UserGems job change events: contacts who joined, departed or were promoted at an account. "
                       "One row per event; mostly Business accounts. Filter Event Date for a period; no latest flag."),
    Source("Demandbase", "Business_Firmographics_Signals", "BT_Demandbase_Intent_Signals__dlm",
           "account_id__c", None, (), applies_to=("Business",), event=True, label="Demandbase",
           count_field="record_id__c", count_label="Intent Signals",
           description="Demandbase intent signals: one row per account, topic and week, with intent score and surge. "
                       "Mostly Business accounts. Average Intent Score by Profile Week for trends; no latest flag."),
    Source("GraphOut", "Business_Firmographics_Signals", "BT_Synth_Relationship_Graph__dlm",
           "src_account_id__c", None, (), event=True, label="Graph Outbound",
           count_field="record_id__c", count_label="Outbound Relationship Edges",
           description="Relationship graph edges leaving an account (it is the source). One row per edge; count edges "
                       "for an account's outbound links. Use Graph Inbound for edges arriving at the account."),
    Source("GraphIn", "Business_Firmographics_Signals", "BT_Synth_Relationship_Graph__dlm",
           "dst_account_id__c", None, (), event=True, label="Graph Inbound",
           count_field="record_id__c", count_label="Inbound Relationship Edges",
           description="Relationship graph edges arriving at an account (it is the destination). One row per edge; "
                       "count edges for an account's inbound links. Use Graph Outbound for edges leaving it."),
    Source("Gong", "Engagement_Offers_Enrichment", "BT_Gong_Call_Sentiment__dlm",
           "account_id__c", None, (), event=True, label="Gong",
           count_field="record_id__c", count_label="Gong Weekly Records",
           description="Gong call sentiment per account, one record per account per week: sentiment, talk ratio, "
                       "deal risk, topics. Average per account; no latest flag. Group by Profile Week for trends."),
    Source("Offers", "Engagement_Offers_Enrichment", "BT_Offer_Eligibility__dlm",
           "account_id__c", None, (), event=True, label="Offers",
           count_field="record_id__c", count_label="Offer Records",
           description="Current offer eligibility: about 12 ranked offers per account with conversion probability and "
                       "expected uplift. One snapshot only, so no latest flag. Measures are per offer; an account's best offer is rank 1."),
    Source("OfferHistory", "Engagement_Offers_Enrichment", "BT_Offer_Eligibility_History__dlm",
           "account_id__c", None, (), event=True, label="Offer History",
           count_field="record_id__c", count_label="Offer History Records",
           description="Monthly history of offer eligibility, about 12 ranked offers per account per month. For trends "
                       "by Start Date; for current offers use Offers. No latest flag."),
)}

# model apiName -> source names, in build order
MODELS: dict[str, list[str]] = {
    "Wealth_Household_Enrichment": ["MoneyGuidePro", "PlaidHeldAway", "MSCI", "Claritas", "CoreLogic",
                                   "EsriBilling", "EsriMailing"],
    "Risk_Credit_Enrichment": ["WorldCheck", "DNB", "Moodys"],
    "Business_Firmographics_Signals": ["Zoominfo", "Harmonic", "BoardEx", "UserGems", "Demandbase",
                                      "GraphOut", "GraphIn"],
    "Engagement_Offers_Enrichment": ["Gong", "Offers", "OfferHistory"],
}

MODEL_DESCRIPTIONS: dict[str, str] = {
    "Wealth_Household_Enrichment": "Wealth and household enrichment per account: financial plans, held-away "
        "assets, ESG, demographics, property and geography. Joins to Account and, through household membership, to Household.",
    "Risk_Credit_Enrichment": "Risk and credit enrichment per account: AML screening, business credit "
        "and market context.",
    "Business_Firmographics_Signals": "Business firmographics and buying signals per account: company "
        "profiles, funding, board relationships, job changes, intent and the relationship graph.",
    "Engagement_Offers_Enrichment": "Engagement and offer enrichment per account: call sentiment, offer "
        "eligibility and eligibility history.",
}

# model apiName -> extra businessPreferences lines (model-specific guidance)
MODEL_EXTRA_BP: dict[str, list[str]] = {
    "Engagement_Offers_Enrichment": [
        "# Offers: a best offer is rank 1 (Recommended Action Rank = 1); to rank accounts by offer use the highest "
        "single Conversion Probability per account, not the average across its offers. "
        "Account Name is not unique; group by Account Id.",
    ],
}
