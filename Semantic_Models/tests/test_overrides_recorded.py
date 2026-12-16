import re
from pathlib import Path

import sdm_lib as L


def test_overridable_matches_recorded_probe():
    text = (Path(__file__).resolve().parent.parent / "README.md").read_text()
    m = re.search(r"^Verified overrides: (.+)$", text, re.M)
    assert m, "README has no 'Verified overrides:' line"
    recorded = [s.strip() for s in m.group(1).split(",")]
    assert recorded == sorted(L.OVERRIDABLE)
    assert "Description" in L.OVERRIDABLE
