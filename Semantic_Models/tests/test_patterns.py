import json

import pytest

import build
import patterns
import sources
from sources import LatestMetric, Source

ALL = ("Person", "Business", "Household")


def fake(**kw) -> Source:
    base = dict(name="Moodys", model="Risk_Credit_Enrichment", dmo="BT_Moodys_Market_Context__dlm",
                key="account_id__c", date="profile_date__c",
                latest_metrics=(LatestMetric("market_cap_usd__c", "AVG"),),
                applies_to=ALL, event=False, label="Moody's Market Context",
                description="Market context snapshots per account.")
    base.update(kw)
    return Source(**base)


def test_account_segment_expression_lists_all_eight_record_types():
    seg = patterns.account_segment()
    assert seg["apiName"] == "Account_Segment_clc" and seg["label"] == "Account Segment"
    e = seg["expression"]
    persons = ("mrZnAAI", "mrZmAAI", "mrZlAAI")
    businesses = ("mrZqAAI", "mrZoAAI", "mrZkAAI", "mrZNAAY")
    assert f"WHEN '012am000001mrZpAAI' THEN 'Household'" in e
    for rt in persons:
        assert f"WHEN '012am000001{rt}' THEN 'Person'" in e
    for rt in businesses:
        assert f"WHEN '012am000001{rt}' THEN 'Business'" in e
    assert e.count("WHEN '012am000001") == 8
    assert "ELSE (IF [Account].[Data_Source_Object] = 'Account' THEN 'Unclassified' ELSE 'No CRM Account' END) END" in e


def test_latest_snapshot_expression_for_moodys_style_source():
    flag, measures = patterns.latest_snapshot(fake())
    assert flag["apiName"] == "Moodys_Is_Latest_clc"
    assert flag["dataType"] == "Boolean"
    assert flag["expression"] == (
        "[Moodys].[Moodys_Profile_Date] = { FIXED [Moodys].[Moodys_Account_Id] : "
        "MAX([Moodys].[Moodys_Profile_Date]) }")
    (m,) = measures
    assert m["apiName"] == "Latest_Market_Cap_Usd_clc"
    assert m["expression"] == "AVG(IF [Moodys_Is_Latest_clc] THEN [Moodys].[Moodys_Market_Cap_Usd] END)"


def test_sum_and_count_true_metrics():
    s = fake(latest_metrics=(LatestMetric("balance__c", "SUM"), LatestMetric("sanctions_hit__c", "COUNT_TRUE")))
    _, (total, hits) = patterns.latest_snapshot(s)
    assert total["expression"] == "SUM(IF [Moodys_Is_Latest_clc] THEN [Moodys].[Moodys_Balance] END)"
    assert "Moodys_Is_Latest_clc" in hits["expression"] and "Moodys_Sanctions_Hit" in hits["expression"]


def test_distinct_metric_uses_count_distinct():
    s = fake(latest_metrics=(LatestMetric("held_away_account_id__c", "COUNT_DISTINCT"),))
    _, (m,) = patterns.latest_snapshot(s)
    assert m["expression"].startswith("COUNTD(")
    assert m["aggregationType"] == "UserAgg"  # a calc measure, never a CountDistinct aggregation
    assert "CountDistinct" not in json.dumps(m)


def test_unknown_latest_fn_is_rejected():
    with pytest.raises(ValueError):
        patterns.latest_snapshot(fake(latest_metrics=(LatestMetric("x__c", "MEDIAN"),)))


def test_hub_filter_and_logic():
    objs = {o["apiName"]: o for o in patterns.hub_objects()}
    acct = objs["Account"]
    assert acct["dataObjectName"] == "ssot__Account__dlm"
    assert acct["filters"] == [{"fieldName": "Account.Data_Source_Object", "operator": "Equals",
                                "value": "Account", "values": []}]
    assert acct["filterLogic"] == "1"
    assert objs["Household"]["filters"] == [{"fieldName": "Household.Household_Record_Type_Id", "operator": "Equals",
                                             "value": "012am000001mrZpAAI", "values": []}]
    assert objs["Household"]["filterLogic"] == "1"
    assert objs["Household"]["dataObjectName"] == "ssot__Account__dlm"
    assert objs["Household_Membership"]["dataObjectName"] == "ssot__AccountContact__dlm"
    assert acct["semanticMeasurements"] == []
    (count,) = patterns.hub_calc_measures()
    assert count["apiName"] == "Account_Count" and count["expression"] == "COUNTD([Account].[Account_Id])"
    assert count["aggregationType"] == "UserAgg"
    hidden = {d["apiName"] for d in acct["semanticDimensions"] if not d["isVisible"]}
    assert {"Account_Id", "Record_Type_Id", "Person_Contact_Id", "Data_Source_Object"} <= hidden


def test_hub_relationships_use_auto_join():
    rels = {r["apiName"]: r for r in patterns.hub_relationships()}
    assert rels["Account_to_Membership"]["cardinality"] == "OneToMany"
    assert rels["Membership_to_Household"]["cardinality"] == "ManyToOne"
    assert all(r["joinType"] == "AUTO" for r in rels.values())


def test_coverage_lines_name_person_only_source():
    corelogic = fake(name="CoreLogic", label="CoreLogic Property", applies_to=("Person",))
    lines = patterns.coverage_lines([corelogic, fake()])
    assert all(l.startswith("#") for l in lines)
    line = next(l for l in lines if "CoreLogic" in l)
    assert "Person" in line and "only" in line
    text = "\n".join(lines)
    assert "use Latest" in text and "for current values" in text and "(All Snapshots)" in text
    assert "Household Membership" in text
    assert "No CRM Account" in text


# --- build -------------------------------------------------------------------------------

SNAP = {"account_id__c": "Text", "profile_date__c": "Date", "market_cap_usd__c": "Number",
        "rating__c": "Text", "record_id__c": "Text", "KQ_x__c": "Text"}


def meta(**kw):
    d = {"label": "L", "description": "D", "visible": True}
    d.update(kw)
    return d


FIELDS = {"account_id__c": meta(label="Account Id", visible=False),
          "profile_date__c": meta(label="Profile Date", description="Snapshot date."),
          "market_cap_usd__c": meta(label="Market Cap", description="Market cap in USD.", agg="Average",
                                    direction="Up", sentiment="SentimentTypeUpIsGood"),
          "rating__c": meta(label="Rating", description="Credit rating.")}


def test_build_fails_on_number_without_agg():
    fields = {**FIELDS, "market_cap_usd__c": meta(label="Market Cap")}
    with pytest.raises(ValueError, match="market_cap_usd__c"):
        build.build_object(fake(), SNAP, fields)


def test_build_object_shapes_profile_source():
    o = build.build_object(fake(), SNAP, FIELDS)
    dims = {d["apiName"]: d for d in o["semanticDimensions"]}
    assert dims["Moodys_Account_Id"]["isVisible"] is False
    assert dims["Moodys_Record_Id"]["isVisible"] is False and dims["Moodys_KQ_X"]["isVisible"] is False
    assert dims["Moodys_Rating"]["isVisible"] is True
    (m,) = o["semanticMeasurements"]
    assert m["label"] == "Market Cap (All Snapshots)"
    assert m["description"].startswith("For trends only.")
    assert m["aggregationType"] == "Average" and m["sentiment"] == "SentimentTypeUpIsGood"


def test_event_source_has_no_latest_calcs():
    gong = fake(name="Gong", event=True, date="call_date__c", latest_metrics=())
    assert patterns.latest_snapshot(gong) == (None, [])
    o = build.build_object(gong, SNAP, FIELDS)
    assert o["semanticMeasurements"][0]["label"] == "Market Cap"  # not relabelled for trends


def test_build_model_assembles_hub_source_and_relationship(tmp_path, monkeypatch):
    (tmp_path / "dmo_snapshots").mkdir()
    (tmp_path / "fields").mkdir()
    s = fake()
    (tmp_path / "dmo_snapshots" / f"{s.dmo}.json").write_text(json.dumps(SNAP))
    (tmp_path / "fields" / f"{s.dmo}.json").write_text(json.dumps(FIELDS))
    monkeypatch.setattr(build, "ROOT", tmp_path)
    monkeypatch.setattr(sources, "SOURCES", {"Moodys": s})
    monkeypatch.setattr(sources, "MODELS", {"Risk_Credit_Enrichment": ["Moodys"]})
    monkeypatch.setitem(sources.MODEL_DESCRIPTIONS, "Risk_Credit_Enrichment", "Risk model.")
    p = build.build_model("Risk_Credit_Enrichment")
    assert p["agentEnabled"] is True and p["queryUnrelatedDataObjects"] == "Union"
    assert p["dataspace"] == "default"
    assert {o["apiName"] for o in p["semanticDataObjects"]} == {
        "Account", "Household_Membership", "Household", "Moodys"}
    rel = next(r for r in p["semanticRelationships"] if r["apiName"] == "Account_to_Moodys")
    c = rel["criteria"][0]
    assert (c["leftSemanticFieldApiName"], c["rightSemanticFieldApiName"]) == ("Account_Id", "Moodys_Account_Id")
    assert {c["apiName"] for c in p["semanticCalculatedDimensions"]} == {"Account_Segment_clc", "Moodys_Is_Latest_clc"}
    assert "Latest_Market_Cap_Usd_clc" in {c["apiName"] for c in p["semanticCalculatedMeasurements"]}
    assert "Moody's Market Context" in p["businessPreferences"]
