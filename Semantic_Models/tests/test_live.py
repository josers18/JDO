"""Live questions: semantic-model answer vs SQL ground truth. Skipped unless SDM_LIVE=1."""
import json
import os
import time
from pathlib import Path

import pytest

import sdm_lib as L

HERE = Path(__file__).resolve().parent
QUESTIONS = json.loads((HERE / "questions.json").read_text())
TIMINGS = HERE.parent / "payloads" / "live_timings.json"
MAX_SECONDS = 20

pytestmark = pytest.mark.skipif(os.environ.get("SDM_LIVE") != "1", reason="set SDM_LIVE=1 to query the org")


def _num(v):
    return None if v is None else float(v)


def _rows(data, ndims):
    out = {}
    for r in data:
        out[tuple("None" if v is None else str(v) for v in r[:ndims])] = tuple(_num(v) for v in r[ndims:])
    return out


def _close(a, b, tol):
    if a is None or b is None:
        return (a or 0) == (b or 0)
    return abs(a - b) <= tol * max(abs(a), abs(b), 1e-9)


def _record(qid, seconds):
    TIMINGS.parent.mkdir(exist_ok=True)
    t = json.loads(TIMINGS.read_text()) if TIMINGS.exists() else {}
    t[qid] = round(seconds, 1)
    TIMINGS.write_text(json.dumps(t, indent=2, sort_keys=True))


@pytest.mark.parametrize("q", QUESTIONS, ids=[q["id"] for q in QUESTIONS])
def test_question(q):
    ids = ""
    if q.get("sample_sql"):
        ids = ", ".join(f"'{r[0]}'" for r in L.sql(q["sample_sql"]))
    where = q["where"].format(ids=ids) if q.get("where") else None
    started = time.time()
    got = L.sql(L.semantic_view(q["model"], q["dims"], q["measures"], where))
    elapsed = time.time() - started
    _record(q["id"], elapsed)
    truth = L.sql(q["truth_sql"].format(ids=ids))
    ndims, tol = len(q["dims"]), q["tolerance"]
    assert elapsed < MAX_SECONDS, f"{q['id']} took {elapsed:.1f}s"
    assert truth, "truth SQL returned no rows"
    if q.get("sum_rows"):
        assert _close(sum(_num(r[-1]) or 0 for r in got), _num(truth[0][-1]), tol)
        return
    g, t = _rows(got, ndims), _rows(truth, ndims)
    live = {k: v for k, v in g.items() if any(x for x in v)}
    base = {k: v for k, v in t.items() if any(x for x in v)}
    assert set(live) == set(base), f"keys differ: semantic-only {set(live)-set(base)}, sql-only {set(base)-set(live)}"
    for k in base:
        for a, b in zip(live[k], base[k]):
            assert _close(a, b, tol), f"{k}: semantic {a} vs sql {b}"
    for key, want in (q.get("expect") or {}).items():
        have = (g.get(tuple(key.split("|")) if ndims else ()) or (None,))[0]
        if want is None:
            assert not have, f"{key!r} expected no data, got {have}"
        else:
            assert have is not None and _close(have, want, tol), f"{key!r}: expected {want}, got {have}"


def _norm(v):
    import html
    return html.unescape(v).strip() if isinstance(v, str) else v


def readback_diff(want: dict, got: dict) -> list[str]:
    """Every key the payload sets must read back equal (sdm.verify skips expressions, aggregation,
    labels, sentiment and relationship criteria; this covers them)."""
    bad = []

    def cmp(path, w, g):
        if isinstance(w, dict):
            for k, v in w.items():
                cmp(f"{path}.{k}", v, (g or {}).get(k) if isinstance(g, dict) else None)
        elif isinstance(w, list):
            if w and isinstance(w[0], dict) and "apiName" in w[0]:
                gm = {x["apiName"]: x for x in g or []}
                for item in w:
                    cmp(f"{path}[{item['apiName']}]", item, gm.get(item["apiName"]))
            elif w and isinstance(w[0], dict):  # criteria, filters: compare positionally
                for i, item in enumerate(w):
                    cmp(f"{path}[{i}]", item, (g or [])[i] if i < len(g or []) else None)
            elif [_norm(x) for x in w] != [_norm(x) for x in g or []]:
                bad.append(f"{path}: {w!r} != {g!r}")
        elif _norm(w) != _norm(g) and not (path.endswith(".joinType") and str(w).lower() == str(g).lower()):
            bad.append(f"{path}: {w!r} != {g!r}")  # the API reports joinType 'Auto' for the 'AUTO' we send

    cmp("model", want, got)
    return bad


@pytest.mark.parametrize("model", ["Wealth_Household_Enrichment"])
def test_readback_matches_payload(model):
    import build
    want = build.build_model(model)
    status, got = L.api("GET", f"/services/data/{L.SDM_VERSION}/ssot/semantic/models/{model}")
    assert status == 200
    assert readback_diff(want, got) == []
