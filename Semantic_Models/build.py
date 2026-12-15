"""Builds model payloads from sources, DMO snapshots and field metadata.

dmo_snapshots/<DMO>.json: {"<column>": "<dataType>"} (Number, Text, Date, DateTime, Boolean).
fields/<DMO>.json: {"<column>": {"label", "description", "visible", "agg", "direction", "sentiment"}}.
"""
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


def build_model(name: str) -> dict:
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
    for n in names or S.MODELS:
        p = out / f"{n}.json"
        p.write_text(json.dumps(build_model(n), sort_keys=True, indent=2) + "\n")
        paths.append(p)
    return paths


def main():
    for p in write_payloads():
        print(p)


if __name__ == "__main__":
    main()
