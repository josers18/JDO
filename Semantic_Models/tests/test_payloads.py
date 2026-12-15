"""Invariants every built model payload must satisfy (offline: models are built from sources, snapshots and fields)."""
import json
from collections import Counter

import pytest

import build
import patterns
import sources as S

MODELS = list(S.MODELS)


@pytest.fixture(scope="module", params=MODELS)
def model(request):
    return build.build_model(request.param)


def _all_dims_meas(m):
    for o in m["semanticDataObjects"]:
        for kind in ("semanticDimensions", "semanticMeasurements"):
            for f in o[kind]:
                yield o, kind, f


def _unique(names, what):
    dupes = [n for n, c in Counter(names).items() if c > 1]
    assert not dupes, f"duplicate {what}: {dupes}"


def test_api_names_unique(model):
    _unique([o["apiName"] for o in model["semanticDataObjects"]], "objects")
    _unique([f["apiName"] for _, _, f in _all_dims_meas(model)], "dimensions/measures")
    _unique([c["apiName"] for k in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements")
             for c in model[k]], "calculations")
    _unique([r["apiName"] for r in model["semanticRelationships"]], "relationships")


def test_descriptions_present(model):
    assert model["description"].strip()
    for o in model["semanticDataObjects"]:
        assert o["description"].strip(), o["apiName"]
    for o, _, f in _all_dims_meas(model):
        if f["isVisible"]:
            assert (f.get("description") or "").strip(), f"{o['apiName']}.{f['apiName']}"
    for k in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements"):
        for c in model[k]:
            assert c["description"].strip(), c["apiName"]


def test_every_measure_has_directionality(model):
    for o, kind, f in _all_dims_meas(model):
        if kind == "semanticMeasurements":
            assert f.get("directionality") in ("Up", "Down"), f["apiName"]
    for c in model["semanticCalculatedMeasurements"]:
        assert c.get("directionality") in ("Up", "Down"), c["apiName"]


def test_no_sentiment_none(model):
    assert "SentimentNone" not in json.dumps(model)
    assert "SentimentTypeNone" not in json.dumps(model)


def test_only_auto_joins(model):
    assert {r["joinType"] for r in model["semanticRelationships"]} <= {"AUTO"}


def test_account_object_filtered_and_segment_present(model):
    account = next(o for o in model["semanticDataObjects"] if o["apiName"] == "Account")
    assert account["filters"] and account["filterLogic"] == "1"
    assert any(c["apiName"] == "Account_Segment_clc" for c in model["semanticCalculatedDimensions"])


def test_business_preferences_mentions_each_source(model):
    srcs = [S.SOURCES[n] for n in S.MODELS[model["apiName"]]]
    for s in srcs:
        assert (s.label or s.name) in model["businessPreferences"], s.name


def test_latest_calcs_only_for_profile_sources(model):
    dims = {c["apiName"] for c in model["semanticCalculatedDimensions"]}
    meas = {c["apiName"] for c in model["semanticCalculatedMeasurements"]}
    for n in S.MODELS[model["apiName"]]:
        s = S.SOURCES[n]
        flag = f"{s.name}_Is_Latest_clc"
        if s.event:
            assert flag not in dims, s.name
            continue
        assert flag in dims, s.name
        for lm in s.latest_metrics:
            sfx = f"_{s.latest_suffix}" if s.latest_suffix else ""
            assert f"Latest_{patterns.pascal(lm.field)}{sfx}_clc" in meas, (s.name, lm.field)


def test_wealth_coverage_rules():
    m = build.build_model("Wealth_Household_Enrichment")
    bp = m["businessPreferences"]
    assert "# CoreLogic: applies to Person accounts only; not Business or Household." in bp
    plaid = next(l for l in bp.split("\n") if l.startswith("# Plaid Held Away"))
    assert plaid.endswith("applies to Person and Business accounts; not Household.")


def test_risk_coverage_rules():
    m = build.build_model("Risk_Credit_Enrichment")
    lines = m["businessPreferences"].split("\n")
    for who in ("WorldCheck", "D&B", "Moody's"):
        line = next(l for l in lines if l.startswith(f"# {who}"))
        assert "applies to all account types" in line, line
        assert "per account type" in line and "segment" in line, line
        assert "household" in line.lower(), line


def test_plaid_has_distinct_account_count():
    m = build.build_model("Wealth_Household_Enrichment")
    latest = next(c for c in m["semanticCalculatedMeasurements"]
                  if c["apiName"] == "Latest_Held_Away_Account_Id_clc")
    assert latest["expression"] == ("COUNTD(IF [PlaidHeldAway_Is_Latest_clc] THEN "
                                    "[PlaidHeldAway].[PlaidHeldAway_Held_Away_Account_Id] END)")
    # Ruling 1: a CountDistinct aggregation is not queryable; distinct counts are COUNTD calc measures.
    assert not any(f.get("aggregationType") == "CountDistinct" for _, _, f in _all_dims_meas(m))


def test_wealth_sources_and_esri_pair():
    m = build.build_model("Wealth_Household_Enrichment")
    objs = {o["apiName"]: o for o in m["semanticDataObjects"]}
    for n in ("MoneyGuidePro", "PlaidHeldAway", "MSCI", "Claritas", "CoreLogic", "EsriBilling", "EsriMailing"):
        assert n in objs
    rels = {r["apiName"]: r for r in m["semanticRelationships"]}
    assert rels["Account_to_EsriBilling"]["criteria"][0]["leftSemanticFieldApiName"] == "Billing_Postal_Code"
    assert rels["Account_to_EsriMailing"]["criteria"][0]["leftSemanticFieldApiName"] == "Mailing_Postal_Code"


def test_count_true_forms_use_boolean_fields():
    m = build.build_model("Wealth_Household_Enrichment")
    calcs = {c["apiName"]: c["expression"] for c in m["semanticCalculatedMeasurements"]}
    assert calcs["Latest_Is_Owner_clc"] == (
        "SUM(IF [CoreLogic_Is_Latest_clc] AND [CoreLogic].[CoreLogic_Is_Owner] THEN 1 ELSE 0 END)")


def test_descriptions_fit_the_api_limit(model):
    """The API rejects descriptions over 255 characters; it also HTML-escapes apostrophes (&#39;)."""
    def size(s):
        return len(s) + 4 * s.count("'")
    items = [model] + model["semanticDataObjects"] + model["semanticCalculatedDimensions"] + model["semanticCalculatedMeasurements"]
    items += [f for _, _, f in _all_dims_meas(model)]
    for i in items:
        assert size(i.get("description") or "") <= 255, i["apiName"]


def test_person_only_and_household_rules_in_wealth_model():
    m = build.build_model("Wealth_Household_Enrichment")
    assert patterns.HOUSEHOLD_NAME_NOT_UNIQUE in m["businessPreferences"]
    assert patterns.PERSON_ONLY in m["businessPreferences"]
    calcs = {c["apiName"]: c for c in m["semanticCalculatedMeasurements"]}
    assert patterns.PERSON_ONLY in calcs["Latest_Estimated_Property_Value_clc"]["description"]
    corelogic = next(o for o in m["semanticDataObjects"] if o["apiName"] == "CoreLogic")
    assert all(patterns.PERSON_ONLY in x["description"] for x in corelogic["semanticMeasurements"])
    hh = next(o for o in m["semanticDataObjects"] if o["apiName"] == "Household")
    hid = next(d for d in hh["semanticDimensions"] if d["apiName"] == "Household_Id")
    assert hid["isVisible"] and "grain" in hid["description"]
    assert "(Esri (" not in " ".join(c["label"] for c in m["semanticCalculatedMeasurements"])


def test_event_sources_have_raw_measures_only():
    """Event sources (Demandbase, UserGems, graph edges) keep raw measures: no latest flag, no Latest_* calcs."""
    m = build.build_model("Business_Firmographics_Signals")
    dims = {c["apiName"] for c in m["semanticCalculatedDimensions"]}
    meas = {c["apiName"] for c in m["semanticCalculatedMeasurements"]}
    events = [S.SOURCES[n] for n in S.MODELS["Business_Firmographics_Signals"] if S.SOURCES[n].event]
    assert {s.name for s in events} == {"UserGems", "Demandbase", "GraphOut", "GraphIn"}
    objs = {o["apiName"]: o for o in m["semanticDataObjects"]}
    for s in events:
        assert f"{s.name}_Is_Latest_clc" not in dims, s.name
        assert not s.latest_metrics, s.name
        assert f"{s.name}_Count_clc" in meas, s.name
        for f in objs[s.name]["semanticMeasurements"]:
            assert "(All Snapshots)" not in f["label"], f["apiName"]
    assert not any(a.startswith("Latest_") and any(x in a for x in ("Intent", "Opportunity", "Edge")) for a in meas)
    # graph: outbound keyed on src, inbound keyed on dst
    rels = {r["apiName"]: r for r in m["semanticRelationships"]}
    assert rels["Account_to_GraphOut"]["criteria"][0]["rightSemanticFieldApiName"] == "GraphOut_Src_Account_Id"
    assert rels["Account_to_GraphIn"]["criteria"][0]["rightSemanticFieldApiName"] == "GraphIn_Dst_Account_Id"


def test_engagement_offers_has_no_latest_calcs():
    m = build.build_model("Engagement_Offers_Enrichment")
    names = [c["apiName"] for k in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements") for c in m[k]]
    assert not [n for n in names if n.startswith("Latest_") or n.endswith("_Is_Latest_clc")], names
    assert {"Gong_Count_clc", "Offers_Count_clc", "OfferHistory_Count_clc"} <= set(names)
