"""Reusable model pieces: account hub, account segment, latest-snapshot calcs, coverage text."""
import re

import sdm_lib as L
from sources import LATEST_FNS, Source

HUB_DMO = "ssot__Account__dlm"
RT = "012am000001"
HOUSEHOLD_RT = ("mrZpAAI",)
PERSON_RT = ("mrZnAAI", "mrZmAAI", "mrZlAAI")
BUSINESS_RT = ("mrZqAAI", "mrZoAAI", "mrZkAAI", "mrZNAAY")
PERSON_ONLY = ("Person-only source. Do not sum by household; the answer for a household is 'no household value'.")
HOUSEHOLD_NAME_NOT_UNIQUE = "Household_Name is not unique across households; group by Household_Id, or do not group by name."


def person_only(source) -> bool:
    return tuple(source.applies_to) == ("Person",)


def pascal(column: str) -> str:
    """DMO column -> apiName part: ssot__Market_Cap__c -> Market_Cap, profile_date__c -> Profile_Date."""
    c = re.sub(r"^ssot__", "", column)
    c = re.sub(r"__(c|dlm)$", "", c)
    return "_".join(p[:1].upper() + p[1:] for p in c.split("_") if p)


def field_api(source: Source, column: str) -> str:
    return f"{source.name}_{pascal(column)}"


def label_of(column: str) -> str:
    return pascal(column).replace("_", " ")


def hub_objects() -> list[dict]:
    account_dims = [
        L.dim("Account_Id", "Account Id", "ssot__Id__c", "Account identifier (key).", visible=False),
        L.dim("Account_Name", "Account Name", "ssot__Name__c", "Customer, company or household name."),
        L.dim("Record_Type_Id", "Record Type Id", "ssot__RecordType__c", "Salesforce record type id (used by Account Segment).", visible=False),
        L.dim("Is_Person_Account", "Is Person Account", "IsPersonAccount__c", "true for individual (person) customers."),
        L.dim("Person_Contact_Id", "Person Contact Id", "PersonContactId__c", "Contact id of a person account (household membership key).", visible=False),
        L.dim("Billing_Postal_Code", "Billing Postal Code", "BillingPostalCode__c", "Billing postal code of the account."),
        L.dim("Mailing_Postal_Code", "Mailing Postal Code", "PersonMailingPostalCode__c", "Mailing postal code of a person account."),
        L.dim("Data_Source_Object", "Data Source Object", "ssot__DataSourceObjectId__c", "Source object the row came from; CRM accounts are 'Account'.", visible=False),
    ]
    account = L.data_object(
        "Account", "Account", HUB_DMO,
        "CRM accounts: people, businesses and households. Web and identity profile rows are excluded.",
        account_dims,
        filters=[{"fieldName": "Account.Data_Source_Object", "operator": "Equals",
                  "value": "Account", "values": []}])
    membership = L.data_object(
        "Household_Membership", "Household Membership", "ssot__AccountContact__dlm",
        "Links a person to the household account they belong to.",
        [L.dim("HM_Id", "Membership Id", "ssot__Id__c", "Membership identifier.", visible=False),
         L.dim("HM_Household_Id", "Household Id", "ssot__AccountId__c", "Household account id.", visible=False),
         L.dim("HM_Individual_Id", "Member Contact Id", "ssot__IndividualId__c", "Contact id of the member.", visible=False)])
    household = L.data_object(
        "Household", "Household", HUB_DMO,
        "The household account a person belongs to (Account data in the household role, household record type only).",
        [L.dim("Household_Id", "Household Id", "ssot__Id__c",
          "Unique household account id; the household grain. Group households by this, not by Household Name."),
         L.dim("Household_Name", "Household Name", "ssot__Name__c", "Name of the household. Not unique (many households share a surname); use Household Id for the grain."),
         L.dim("Household_Record_Type_Id", "Household Record Type Id", "ssot__RecordType__c",
               "Salesforce record type id (the Household object keeps only the household record type).", visible=False)],
        filters=[{"fieldName": "Household.Household_Record_Type_Id", "operator": "Equals",
                  "value": f"{RT}{HOUSEHOLD_RT[0]}", "values": []}])
    return [account, membership, household]


def hub_calc_measures() -> list[dict]:
    """Calculated measures over hub fields. A calc measure inside an object's semanticMeasurements
    is accepted on write but not queryable (row-level), so it lives at model level."""
    return [L.distinct_count_meas(
        "Account_Count", "Account Count", "Account", "Account_Id",
        "Number of distinct CRM accounts (people, businesses and households).")]


def hub_relationships() -> list[dict]:
    return [
        L.relationship("Account_to_Membership", "Account", "Household_Membership",
                       "Person_Contact_Id", "HM_Individual_Id", "OneToMany"),
        L.relationship("Membership_to_Household", "Household_Membership", "Household",
                       "HM_Household_Id", "Household_Id", "ManyToOne"),
    ]


def account_segment() -> dict:
    whens = [(rt, "Household") for rt in HOUSEHOLD_RT] + [(rt, "Person") for rt in PERSON_RT] \
        + [(rt, "Business") for rt in BUSINESS_RT]
    cases = " ".join(f"WHEN '{RT}{rt}' THEN '{seg}'" for rt, seg in whens)
    expr = (f"CASE [Account].[Record_Type_Id] {cases} "
            "ELSE (IF [Account].[Data_Source_Object] = 'Account' THEN 'Unclassified' ELSE 'No CRM Account' END) END")
    return L.calc_dim(
        "Account_Segment_clc", "Account Segment", expr, "Text",
        "Person, Business, Household, Unclassified (CRM account with no record type) or "
        "No CRM Account (fact row matching no CRM account, e.g. web or identity profiles).")


def _latest_expr(fn: str, flag: str, obj: str, field: str) -> str:
    ref = f"[{obj}].[{field}]"
    if fn == "SUM":
        return f"SUM(IF [{flag}] THEN {ref} END)"
    if fn == "AVG":
        return f"AVG(IF [{flag}] THEN {ref} END)"
    if fn == "COUNT_DISTINCT":
        return f"COUNTD(IF [{flag}] THEN {ref} END)"
    if fn == "COUNT_TRUE":
        return f"SUM(IF [{flag}] AND {ref} THEN 1 ELSE 0 END)"
    raise ValueError(f"unknown latest metric fn {fn!r}; expected one of {LATEST_FNS}")


def latest_snapshot(source: Source, fields: dict | None = None) -> tuple[dict | None, list[dict]]:
    """Is-latest flag plus one Latest_<Metric>_clc per latest metric. Event sources get none."""
    if source.event:
        return None, []
    fields = fields or {}
    obj = source.name
    key, date = field_api(source, source.key), field_api(source, source.date)
    flag_api = f"{obj}_Is_Latest_clc"
    label = source.label or source.name
    flag = L.calc_dim(
        flag_api, f"Is Latest {label} Snapshot",
        f"[{obj}].[{date}] = {{ FIXED [{obj}].[{key}] : MAX([{obj}].[{date}]) }}", "Boolean",
        f"True for each key's most recent {label} snapshot. Filter to true for current values.")
    measures = []
    for lm in source.latest_metrics:
        meta = fields.get(lm.field, {})
        mlabel = meta.get("label") or label_of(lm.field)
        sfx = f"_{source.latest_suffix}" if source.latest_suffix else ""
        m = L.calc_meas(
            f"Latest_{pascal(lm.field)}{sfx}_clc",
            f"Latest {mlabel}" + (f" ({source.latest_suffix} Zip)" if sfx else ""),
            _latest_expr(lm.fn, flag_api, obj, field_api(source, lm.field)),
            f"{mlabel} using only each key's latest {label} snapshot (current value). "
            + (PERSON_ONLY if person_only(source) else meta.get("description", "")),
            direction=meta.get("direction") or "Up", sentiment=meta.get("sentiment"))
        measures.append(m)
    return flag, measures


def _segments_text(applies_to: tuple) -> str:
    present = [s for s in ("Person", "Business", "Household") if s in applies_to]
    absent = [s for s in ("Person", "Business", "Household") if s not in applies_to]
    if len(present) == 3:
        return "applies to all account types (Person, Business, Household)."
    if len(present) == 1:
        return f"applies to {present[0]} accounts only; not {' or '.join(absent)}."
    return f"applies to {' and '.join(present)} accounts; not {absent[0]}."


PER_ACCOUNT_TYPE = ("Values are per account type: report the segment asked about; "
                    "do not sum accounts into a household.")


def coverage_lines(sources: list[Source]) -> list[str]:
    """Business-preference lines (single home for the text, reused by extensions)."""
    lines = []
    for s in sources:
        label = s.label or s.name
        who = label if label == s.name else f"{label} ({s.name})"
        lines.append(f"# {who}: {_segments_text(s.applies_to)}" + (f" {PERSON_ONLY}" if person_only(s) else "")
                     + (f" {PER_ACCOUNT_TYPE}" if s.per_account_type else ""))
    lines += [
        "# Current vs trend: use Latest ... measures (and Is Latest ... = true) for current values; "
        "raw (All Snapshots) measures only for trends over time. Never average across snapshots for a current value.",
        "# Text fields (ratings, tiers): group by the field and filter the matching Is Latest ... flag to true.",
        "# Household path: a person reaches their household through Household Membership "
        "(Account.Person_Contact_Id = member contact, then Household Id); Household Name is the household's name.",
        f"# {HOUSEHOLD_NAME_NOT_UNIQUE}",
        "# Account Segment: Person, Business, Household, Unclassified (CRM account with no record type), "
        "and No CRM Account (a fact row matching no CRM account, such as web or identity profiles; not a customer).",
    ]
    return lines
