"""Source table: which enrichment DMOs feed which model. Tasks 4-7 add the real entries."""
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


SOURCES: dict[str, Source] = {}

# model apiName -> source names, in build order
MODELS: dict[str, list[str]] = {
    "Wealth_Household_Enrichment": [],
    "Risk_Credit_Enrichment": [],
    "Business_Firmographics_Signals": [],
    "Engagement_Offers_Enrichment": [],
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
