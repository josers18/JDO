"""Builds model payloads from sources, DMO snapshots and field metadata.

dmo_snapshots/<DMO>.json: {"<column>": "<dataType>"} (Number, Text, Date, DateTime, Boolean).
fields/<DMO>.json: {"<column>": {"label", "description", "visible", "agg", "direction", "sentiment"}}.
"""
import html
import json
import re
from pathlib import Path

import patterns
import sdm_lib as L
import sources as S
from sources import Source

ROOT = Path(__file__).parent
AGGS = ("Sum", "Average", "Min", "None")
INTERNAL_RE = re.compile(r"^(record_id|org_id|internalorganization|generated_at|kq_.*|datasource.*)$", re.I)


def is_internal(column: str) -> bool:
    return bool(INTERNAL_RE.match(re.sub(r"__c$", "", re.sub(r"^ssot__", "", column))))


def build_object(source: Source, snapshot: dict, fields: dict) -> dict:
    dims, meass = [], []
    for col, dtype in snapshot.items():
        api = patterns.field_api(source, col)
        hidden = is_internal(col) or col == source.key
        meta = fields.get(col)
        if meta is None:
            if not hidden:
                raise ValueError(f"{source.name}: no field metadata for {col}")
            meta = {}
        label = meta.get("label") or patterns.label_of(col)
        desc = meta.get("description") or ""
        visible = bool(meta.get("visible", True)) and not hidden
        if visible and not desc:
            raise ValueError(f"{source.name}: visible field {col} has no description")
        if dtype == "Number" and not hidden:
            agg = meta.get("agg")
            if agg not in AGGS:
                raise ValueError(f"{source.name}: Number field {col} needs agg in {AGGS}, got {agg!r}")
            if not source.event:
                label, desc = f"{label} (All Snapshots)", f"For trends only. {desc}"
            if patterns.person_only(source):
                desc = f"{desc} {patterns.PERSON_ONLY}"
            m = L.meas(api, label, col, desc, agg, meta.get("direction") or "Up", meta.get("sentiment"))
            m["isVisible"] = visible
            meass.append(m)
        else:
            dt = dtype if dtype in ("Text", "Date", "DateTime", "Boolean") else "Text"
            dims.append(L.dim(api, label, col, desc or None, dt, visible))
    if not source.description:
        raise ValueError(f"{source.name}: source has no description")
    return L.data_object(source.name, source.label or source.name, source.dmo, source.description, dims, meass)


def _load(folder: str, dmo: str) -> dict:
    return json.loads((ROOT / folder / f"{dmo}.json").read_text())


EXT_SUFFIX = "_Enriched"
EXISTING_BASES = ("Financial_Accounts", "Transactions", "Trades", "Web_Engagements", "CSAT_NPS_Model")
_FIELD_KEYS = ("apiName", "label", "dataObjectFieldName", "dataType", "displayCategory", "semanticDataType",
               "sortOrder", "aggregationType", "decimalPlace", "directionality")
_CALC_KEYS = ("apiName", "label", "expression", "dataType", "displayCategory", "level", "semanticDataType",
              "sortOrder", "aggregationType", "totalAggregationType", "decimalPlace", "directionality",
              "shouldTreatNullsAsZeros", "filters")
_MARK = {"semanticOverridePolicyType": "Merge"}


def _text(s):
    """Backups hold the API's HTML-escaped text; the API escapes again on read, so write plain text."""
    return html.unescape(s) if s else s


def _extend_fields(base_fields: list, spec: dict) -> list:
    out = []
    for f in base_fields:
        s = spec.get(f["apiName"])
        if s is None:
            continue
        desc = s.get("description") or _text(f.get("description"))
        visible = bool(s.get("visible", f["isVisible"]))
        changed = []
        if s.get("description") and s["description"] != _text(f.get("description")):
            changed.append("Description")
        if visible != f["isVisible"]:
            changed.append("Visibility")
        if not changed:
            continue
        e = {k: f[k] for k in _FIELD_KEYS if k in f}
        e.update(description=desc, isVisible=visible, overriddenProperties=changed, **_MARK)
        out.append(e)
    return out


def build_extension(base: str) -> dict:
    """<Base>_Enriched: extension of an existing model that overrides descriptions and visibility only.
    BusinessPreferences replace the base value, so the base text is copied verbatim ahead of the new lines.
    Sentiment is not overridable (README), so measure direction lives in the descriptions."""
    got = json.loads((ROOT / "backups" / f"{base}.v67.0.json").read_text())
    spec = json.loads((ROOT / "existing" / f"{base}.json").read_text())
    objects = []
    for o in got["semanticDataObjects"]:
        s = spec["objects"].get(o["apiName"], {})
        dims = _extend_fields(o.get("semanticDimensions", []), s.get("fields", {}))
        meass = _extend_fields(o.get("semanticMeasurements", []), s.get("fields", {}))
        desc = s.get("description") or _text(o.get("description"))
        changed = ["Description"] if s.get("description") and s["description"] != _text(o.get("description")) else []
        if not (dims or meass or changed):
            continue
        e = {k: o[k] for k in ("apiName", "label", "dataObjectName", "dataObjectType") if k in o}
        e.update(description=desc, shouldIncludeAllFields=False, semanticDimensions=dims, semanticMeasurements=meass,
                 baseModelApiName=base, overriddenProperties=changed, **_MARK)
        objects.append(e)
    calcs = {}
    for key in ("semanticCalculatedDimensions", "semanticCalculatedMeasurements"):
        calcs[key] = []
        for c in got.get(key, []):
            d = spec.get("calc_descriptions", {}).get(c["apiName"])
            hidden = c["apiName"] in spec.get("hidden_calcs", [])
            changed_desc = bool(d) and d != _text(c.get("description"))
            if c.get("isSystemDefinition") or not (hidden or changed_desc):  # system calcs cannot be overridden
                continue
            e = {k: _text(c[k]) if k == "expression" else c[k] for k in _CALC_KEYS if k in c}
            e.update(description=d or _text(c.get("description")), isVisible=c["isVisible"] and not hidden,
                     overriddenProperties=(["Description"] if changed_desc else []) + (["Visibility"] if hidden else []),
                     baseModelApiName=base, **_MARK)
            calcs[key].append(e)
    new = spec.get("new_calcs", {})  # calcs the extension adds (extensions can add calcs; probed 2026-12-15)
    calcs["semanticCalculatedDimensions"] += [
        L.calc_dim(d["apiName"], d["label"], d["expression"], d["dataType"], d["description"])
        for d in new.get("dimensions", [])]
    calcs["semanticCalculatedMeasurements"] += [
        L.calc_meas(m["apiName"], m["label"], m["expression"], m["description"], m.get("direction", "Up"))
        for m in new.get("measures", [])]
    bp = L.merge_business_preferences((_text(got.get("businessPreferences")) or "").rstrip("\n") or None, spec["bp_lines"])
    return {"apiName": base + EXT_SUFFIX, "label": spec.get("label") or got["label"] + " Enriched",
            "description": spec["description"], "dataspace": got["dataspace"],
            "agentEnabled": spec.get("agentEnabled", got["agentEnabled"]), "queryUnrelatedDataObjects": got["queryUnrelatedDataObjects"],
            "businessPreferences": bp, "baseModels": [{"apiName": base}],
            "semanticDataObjects": objects, "semanticRelationships": [], **calcs}


def build_model(name: str) -> dict:
    if name.endswith(EXT_SUFFIX) and name[:-len(EXT_SUFFIX)] in EXISTING_BASES:
        return build_extension(name[:-len(EXT_SUFFIX)])
    srcs = [S.SOURCES[n] for n in S.MODELS[name]]
    objects, rels = patterns.hub_objects(), patterns.hub_relationships()
    cdims, cmeas = [patterns.account_segment()], patterns.hub_calc_measures()
    for s in srcs:
        fields = _load("fields", s.dmo)
        objects.append(build_object(s, _load("dmo_snapshots", s.dmo), fields))
        rels.append(L.relationship(f"Account_to_{s.name}", "Account", s.name, s.join_field,
                                   patterns.field_api(s, s.key), "OneToMany"))
        flag, latest = patterns.latest_snapshot(s, fields)
        if flag:
            cdims.append(flag)
            cmeas += latest
        if s.count_field:
            cmeas.append(L.distinct_count_meas(
                f"{s.name}_Count_clc", s.count_label, s.name, patterns.field_api(s, s.count_field),
                f"Number of distinct {s.count_label.lower()} (raw row count; event source, no latest snapshot)."))
    bp = patterns.coverage_lines(srcs)
    if all(s.event for s in srcs):  # no Latest measures or flags exist, so the Latest guidance would mislead
        bp = [l for l in bp if not l.startswith(("# Current vs trend", "# Text fields"))]
    bp += S.MODEL_EXTRA_BP.get(name, [])
    return {"apiName": name, "label": name.replace("_", " "), "description": S.MODEL_DESCRIPTIONS[name],
            "dataspace": "default", "agentEnabled": True, "queryUnrelatedDataObjects": "Union",
            "businessPreferences": L.merge_business_preferences(None, bp),
            "semanticDataObjects": objects, "semanticRelationships": rels,
            "semanticCalculatedDimensions": cdims, "semanticCalculatedMeasurements": cmeas}


def write_payloads(names=None) -> list[Path]:
    out = ROOT / "payloads"
    out.mkdir(exist_ok=True)
    paths = []
    for n in names or [*S.MODELS, *(b + EXT_SUFFIX for b in EXISTING_BASES)]:
        p = out / f"{n}.json"
        p.write_text(json.dumps(build_model(n), sort_keys=True, indent=2) + "\n")
        paths.append(p)
    return paths


def main():
    for p in write_payloads():
        print(p)


if __name__ == "__main__":
    main()
