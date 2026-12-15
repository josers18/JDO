"""Task 8: the five base models are backed up and their baseline answers captured (offline)."""
import json
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
BACKUPS = HERE.parent / "backups"
MODELS = ["Financial_Accounts", "Transactions", "Trades", "Web_Engagements", "CSAT_NPS_Model"]


def test_backups_and_baseline_exist():
    for m in MODELS:
        got = json.loads((BACKUPS / f"{m}.v67.0.json").read_text())
        assert got["apiName"] == m
    baseline = json.loads((HERE / "baseline.json").read_text())
    for m in MODELS:
        entries = [e for e in baseline if e["model"] == m]
        assert len(entries) >= 3, m
        for e in entries:
            assert (e["dims"] or e["measures"]) and e["rows"], (m, e)
