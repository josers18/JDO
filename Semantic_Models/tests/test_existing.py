"""Task 9: <Base>_Enriched extensions carry AI context without touching the base models (offline)."""
import html
import json
from pathlib import Path

import pytest

import build
import sdm_lib as L

ROOT = Path(__file__).resolve().parent.parent
BASES = ["Financial_Accounts", "Transactions", "Trades", "Web_Engagements", "CSAT_NPS_Model"]
OVERRIDE_PROPS = {"Description", "Visibility"}


def backup(base):
    return json.loads((ROOT / "backups" / f"{base}.v67.0.json").read_text())


def fields(obj):
    return obj.get("semanticDimensions", []) + obj.get("semanticMeasurements", [])


def cost(text):  # the API escapes each apostrophe to &#39; (+4 characters)
    return len(text) + 4 * text.count("'")


@pytest.mark.parametrize("base", BASES)
def test_every_visible_field_described_after_merge(base):
    ext = build.build_extension(base)
    eobjs = {o["apiName"]: o for o in ext["semanticDataObjects"]}
    for obj in backup(base)["semanticDataObjects"]:
        e = eobjs.get(obj["apiName"], {})
        efields = {f["apiName"]: f for f in fields(e)}
        for f in fields(obj):
            o = efields.get(f["apiName"], {})
            visible = o.get("isVisible", f["isVisible"])
            desc = o.get("description") or f.get("description")
            if visible:
                assert desc, f"{base}.{obj['apiName']}.{f['apiName']} has no description after merge"
        assert e.get("description") or obj.get("description"), f"{base}.{obj['apiName']} object has no description"


@pytest.mark.parametrize("base", BASES)
def test_overrides_carry_markers(base):
    ext = build.build_extension(base)
    assert ext["baseModels"] == [{"apiName": base}]
    assert ext["apiName"] == f"{base}_Enriched"
    base_objs = {o["apiName"]: o for o in backup(base)["semanticDataObjects"]}
    for o in ext["semanticDataObjects"]:
        assert o["baseModelApiName"] == base and o["semanticOverridePolicyType"] == "Merge"
        bo = base_objs[o["apiName"]]
        bf = {f["apiName"]: f for f in fields(bo)}
        for f in fields(o):
            b = bf[f["apiName"]]
            changed = set()
            if html.unescape(f.get("description") or "") != html.unescape(b.get("description") or ""):
                changed.add("Description")
            if f["isVisible"] != b["isVisible"]:
                changed.add("Visibility")
            assert changed, f"{o['apiName']}.{f['apiName']} is listed but unchanged"
            assert set(f["overriddenProperties"]) == changed and len(f["overriddenProperties"]) == len(changed)
            assert f["semanticOverridePolicyType"] == "Merge"
    for key in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements"):
        in_base = {c["apiName"] for c in backup(base).get(key, [])}
        for c in ext[key]:
            if c["apiName"] not in in_base:  # new calc added by the extension, not an override
                assert "overriddenProperties" not in c and "baseModelApiName" not in c
                continue
            b = next(x for x in backup(base)[key] if x["apiName"] == c["apiName"])
            changed = set()
            if html.unescape(c["description"]) != html.unescape(b.get("description") or ""):
                changed.add("Description")
            if c["isVisible"] != b["isVisible"]:
                changed.add("Visibility")
            assert set(c["overriddenProperties"]) == changed and c["semanticOverridePolicyType"] == "Merge"


@pytest.mark.parametrize("base", BASES)
def test_only_overridable_properties_are_overridden(base):
    ext = build.build_extension(base)
    props = set()
    for o in ext["semanticDataObjects"]:
        props |= set(o.get("overriddenProperties", []))
        for f in fields(o):
            props |= set(f["overriddenProperties"])
    for key in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements"):
        for c in ext[key]:
            props |= set(c.get("overriddenProperties", []))
    assert props <= L.OVERRIDABLE and props <= OVERRIDE_PROPS


@pytest.mark.parametrize("base", BASES)
def test_existing_bp_preserved(base):
    """BusinessPreferences replace the base value, so every base line must be copied verbatim."""
    ext_lines = {l.strip() for l in ext_bp(base).split("\n")}
    base_text = html.unescape(backup(base).get("businessPreferences") or "")
    for line in base_text.split("\n"):
        if line.strip():
            assert line.strip() in ext_lines, f"{base}: base BP line lost: {line[:60]}"
    assert ext_bp(base).startswith(base_text.rstrip("\n")) or not base_text


def ext_bp(base):
    return build.build_extension(base)["businessPreferences"]


@pytest.mark.parametrize("base", BASES)
def test_agent_enabled_mirrors_base_unless_spec_overrides(base):
    want = {"Trades": True, "Web_Engagements": True, "CSAT_NPS_Model": True}.get(base, backup(base)["agentEnabled"])
    assert build.build_extension(base)["agentEnabled"] is want


@pytest.mark.parametrize("base", BASES)
def test_no_sentiment_and_descriptions_fit(base):
    def keys(o):  # only a "sentiment" key is forbidden; the word may appear in prose
        if isinstance(o, dict):
            return set(o) | {k for v in o.values() for k in keys(v)}
        return {k for v in o for k in keys(v)} if isinstance(o, list) else set()
    assert "sentiment" not in {k.lower() for k in keys(json.loads((ROOT / "existing" / f"{base}.json").read_text()))}
    ext = build.build_extension(base)
    texts = [ext["description"]]
    for o in ext["semanticDataObjects"]:
        texts.append(o.get("description") or "")
        texts += [f.get("description") or "" for f in fields(o)]
    for key in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements"):
        texts += [c.get("description") or "" for c in ext[key]]
    for t in texts:
        assert cost(html.unescape(t)) <= 255, t


def test_financial_accounts_latest_snapshot_totals():
    ext = build.build_extension("Financial_Accounts")
    meas = {c["apiName"]: c for c in ext["semanticCalculatedMeasurements"]}
    dims = {c["apiName"]: c for c in ext["semanticCalculatedDimensions"]}
    for name, flag in (("Total_Current_Deposit_Balance_clc", "Deposits_Is_Latest_clc"),
                       ("Total_Current_Loan_Balance_clc", "Loans_Is_Latest_clc")):
        m = meas[name]
        assert m["expression"].startswith(f"SUM(IF [{flag}] THEN ") and flag in dims
        assert "FIXED" in dims[flag]["expression"] and "sentiment" not in m
        assert cost(m["description"]) <= 255
    base_names = {c["apiName"] for c in backup("Financial_Accounts")["semanticCalculatedMeasurements"]}
    assert not set(meas) & base_names - {"gen_ai_Loan_To_Deposit_Ratio_clc"}


def test_financial_accounts_current_loan_to_deposit_ratio():
    ext = build.build_extension("Financial_Accounts")
    meas = {c["apiName"]: c for c in ext["semanticCalculatedMeasurements"]}
    assert meas["gen_ai_Loan_To_Deposit_Ratio_clc"]["isVisible"] is False  # all-snapshot ratio is hidden
    assert meas["gen_ai_Loan_To_Deposit_Ratio_clc"]["overriddenProperties"] == ["Description", "Visibility"]
    m = meas["Loan_To_Deposit_Ratio_Current_clc"]
    assert m["expression"] == ("SUM(IF [Loans_Is_Latest_clc] THEN [Loans].[Loan_Balance] END) / "
                               "SUM(IF [Deposits_Is_Latest_clc] THEN [Deposits].[current_balance] END)")
    assert "sentiment" not in m and cost(m["description"]) <= 255


def test_financial_accounts_average_deposit_measure():
    ext = build.build_extension("Financial_Accounts")
    meas = {c["apiName"]: c for c in ext["semanticCalculatedMeasurements"]}
    m = meas["Average_Current_Deposit_Balance_clc"]
    assert m["expression"] == "AVG(IF [Deposits_Is_Latest_clc] THEN [Deposits].[current_balance] END)"
    assert "sentiment" not in m and cost(m["description"]) <= 255
    assert "Average_Current_Deposit_Balance_clc" not in {
        c["apiName"] for c in backup("Financial_Accounts")["semanticCalculatedMeasurements"]}


def test_new_calcs_leave_field_overrides_unchanged():
    ext = build.build_extension("Financial_Accounts")
    deposits = next(o for o in ext["semanticDataObjects"] if o["apiName"] == "Deposits")
    cur = next(f for f in deposits["semanticMeasurements"] if f["apiName"] == "current_balance")
    assert cur["overriddenProperties"] == ["Description"]
    assert "Total Current Deposit Balance" in cur["description"]


def test_financial_accounts_label_and_description_own_balances():
    ext = build.build_extension("Financial_Accounts")
    assert ext["label"] == "Financial Account Balances"
    assert "balance questions" in ext["description"] and cost(ext["description"]) <= 255
    assert build.build_extension("Trades")["label"].endswith(" Enriched")
