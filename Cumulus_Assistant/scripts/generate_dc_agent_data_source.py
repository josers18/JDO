#!/usr/bin/env python3
"""Generate DC_Agent_Data_Source__mdt records from the Data Cloud inventory.

The allowlist is every DMO whose Ready flag is set in the "Customer-Facing DMOs" sheet
of the jdo-gj9q5q inventory workbook, except the Content and Vector_Embedding categories
(unstructured data, handled by a later retriever phase). The workbook is a gitignored
output of DataCloud_Inventory, so regenerate it there first.

Calculated insights (__cio) are not DMOs, so they are not in the workbook. EXTRA_RECORDS lists the
ones the agent queries, so regeneration keeps their allowlist records.

Usage:
    python3 -I scripts/generate_dc_agent_data_source.py [path/to/data_stream_inventory.xlsx]
"""
import glob
import pathlib
import re
import sys
from xml.sax.saxutils import escape

from openpyxl import load_workbook

EXCLUDED_CATEGORIES = {"Content", "Vector_Embedding"}
PROJECT_ROOT = pathlib.Path(__file__).resolve().parents[1]
DEFAULT_XLSX = PROJECT_ROOT.parent / "DataCloud_Inventory/output/jdo-gj9q5q/data_stream_inventory.xlsx"
# (api name, category, connector types) for allowlisted objects that are not in the inventory workbook.
EXTRA_RECORDS = [
    ("Fraud_Pattern_Features__cio", "Related", "DATACLOUD"),
    ("Fraud_Pattern_Flagged_Txns__cio", "Related", "DATACLOUD"),
]
OUT_DIR = PROJECT_ROOT / "force-app/main/default/customMetadata"
RECORD = """<?xml version="1.0" encoding="UTF-8"?>
<CustomMetadata xmlns="http://soap.sforce.com/2006/04/metadata" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
    <label>{label}</label>
    <protected>false</protected>
    <values>
        <field>Category__c</field>
        <value xsi:type="xsd:string">{category}</value>
    </values>
    <values>
        <field>Connector_Types__c</field>
        <value xsi:type="xsd:string">{connectors}</value>
    </values>
    <values>
        <field>DMO_API_Name__c</field>
        <value xsi:type="xsd:string">{dmo}</value>
    </values>
</CustomMetadata>
"""


def developer_name(dmo):
    """Salesforce developer names: letters, digits and single underscores, starting with a letter, max 40."""
    base = re.sub(r"__(dlm|cio)$", "", dmo)
    name = re.sub(r"[^A-Za-z0-9]+", "_", base).strip("_")
    if not name[0].isalpha():
        name = "DMO_" + name
    return name[:40].rstrip("_")


def label(dmo):
    """Record labels are capped at 40 characters."""
    return re.sub(r"__(dlm|cio)$", "", dmo).replace("_", " ")[:40]


def main():
    xlsx = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    sheet = load_workbook(xlsx, read_only=True, data_only=True)["Customer-Facing DMOs"]
    rows = list(sheet.iter_rows(values_only=True))
    col = {name: i for i, name in enumerate(rows[0])}

    selected = []
    for r in rows[1:]:
        dmo = r[col["DMO Name"]]
        if not dmo or str(r[col["Ready"]]).strip().lower() not in {"true", "yes", "1"}:
            continue
        if r[col["DMO Category"]] in EXCLUDED_CATEGORIES:
            continue
        selected.append((dmo.strip(), str(r[col["DMO Category"]] or "").strip(),
                         str(r[col["Connector Types"]] or "").strip()))

    by_name = {}
    for dmo, category, connectors in selected + EXTRA_RECORDS:
        dev = developer_name(dmo)
        if dev in by_name:
            raise SystemExit(f"developer name collision: {dev} for {by_name[dev][0]} and {dmo}")
        by_name[dev] = (dmo, category, connectors)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old in glob.glob(str(OUT_DIR / "DC_Agent_Data_Source.*.md-meta.xml")):
        pathlib.Path(old).unlink()
    for dev, (dmo, category, connectors) in sorted(by_name.items()):
        text = RECORD.format(label=escape(label(dmo)), category=escape(category),
                             connectors=escape(connectors[:255]), dmo=escape(dmo))
        (OUT_DIR / f"DC_Agent_Data_Source.{dev}.md-meta.xml").write_text(text, encoding="utf-8")
    print(f"wrote {len(by_name)} records to {OUT_DIR}")


if __name__ == "__main__":
    main()
