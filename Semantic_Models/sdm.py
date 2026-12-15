"""CLI: build | apply <model> | verify <model> | delete <model> | backup | baseline."""
import html
import json
import sys
from pathlib import Path

import build
import sdm_lib as L


def _txt(s):
    """The API returns apostrophes HTML-escaped (&#39;); compare unescaped."""
    return html.unescape(s).strip() if s else None


def _by_api(items):
    return {i["apiName"]: i for i in items or []}


def verify(name: str, payload: dict | None = None) -> list[str]:
    """Read the model back and list what did not persist (empty list = ok)."""
    want = payload or build.build_model(name)
    status, got = L.api("GET", f"/services/data/{L.SDM_VERSION}/ssot/semantic/models/{name}")
    if status != 200:
        return [f"GET {name} -> {status}"]
    bad = []
    if got.get("agentEnabled") != want["agentEnabled"]:
        bad.append("agentEnabled")
    if _txt(got.get("businessPreferences")) != _txt(want["businessPreferences"]):
        bad.append("businessPreferences")
    if not got.get("description"):
        bad.append("model description")
    gobjs = _by_api(got.get("semanticDataObjects"))
    for o in want["semanticDataObjects"]:
        g = gobjs.get(o["apiName"])
        if g is None:
            bad.append(f"object {o['apiName']} missing")
            continue
        if o.get("filters") and (g.get("filters") != o["filters"] or not g.get("filterLogic")):
            bad.append(f"object {o['apiName']} filters")
        if o["description"] and _txt(g.get("description")) != _txt(o["description"]):
            bad.append(f"object {o['apiName']} description")
        for kind in ("semanticDimensions", "semanticMeasurements"):
            gf = _by_api(g.get(kind))
            for f in o[kind]:
                gv = gf.get(f["apiName"])
                if gv is None:
                    bad.append(f"{o['apiName']}.{f['apiName']} missing")
                elif _txt(gv.get("description")) != _txt(f.get("description")):
                    bad.append(f"{o['apiName']}.{f['apiName']} description")
                elif gv.get("isVisible") != f["isVisible"]:
                    bad.append(f"{o['apiName']}.{f['apiName']} isVisible")
    for kind in ("semanticRelationships", "semanticCalculatedDimensions", "semanticCalculatedMeasurements"):
        gk = _by_api(got.get(kind))
        for i in want[kind]:
            gv = gk.get(i["apiName"])
            if gv is None:
                bad.append(f"{kind} {i['apiName']} missing")
            elif kind != "semanticRelationships" and _txt(gv.get("description")) != _txt(i["description"]):
                bad.append(f"{kind} {i['apiName']} description")
    return bad


HERE = Path(__file__).resolve().parent
BASE_MODELS = ["Financial_Accounts", "Transactions", "Trades", "Web_Engagements", "CSAT_NPS_Model"]


def backup() -> None:
    """Save the raw GET body of each base model to backups/<name>.v67.0.json (read-only)."""
    out = HERE / "backups"
    out.mkdir(exist_ok=True)
    for name in BASE_MODELS:
        status, got = L.api("GET", f"/services/data/{L.SDM_VERSION}/ssot/semantic/models/{name}")
        if status != 200 or got.get("apiName") != name:
            raise RuntimeError(f"backup {name}: GET -> {status}")
        (out / f"{name}.v67.0.json").write_text(json.dumps(got, indent=2) + "\n")
        print(f"backed up {name}")


def baseline(per_model: int = 3) -> None:
    """Run bounded SEMANTIC_VIEW questions (one dimension, one measure) against each backed-up model."""
    entries = []
    for name in BASE_MODELS:
        got = json.loads((HERE / "backups" / f"{name}.v67.0.json").read_text())
        # Only calculated measures are aggregated (plain Sum measures are row-level and not queryable), and
        # the engine rejects dimension names that repeat across the model's objects.
        hub = {r["rightSemanticDefinitionApiName"] for r in got["semanticRelationships"]}
        objs = sorted(got["semanticDataObjects"], key=lambda o: o["apiName"] not in hub)
        names = [f["apiName"] for o in objs for f in o.get("semanticDimensions", [])]
        dims = [d["apiName"] for d in got.get("semanticCalculatedDimensions", []) if d.get("isVisible")]
        dims += [d["apiName"] for o in objs for d in o.get("semanticDimensions", [])
                 if d.get("isVisible") and names.count(d["apiName"]) == 1]
        measures = [m["apiName"] for m in got.get("semanticCalculatedMeasurements", []) if m.get("isVisible")]
        found = attempts = 0
        for d in dims:
            if found == per_model or attempts == 12:
                break
            m = measures[found % len(measures)]
            attempts += 1
            try:
                rows = L.sql(L.semantic_view(name, [d], [m]) + " LIMIT 20")
            except RuntimeError as e:
                print(f"  skip {name} {d}/{m}: {str(e)[:100]}")
                continue
            if rows:
                entries.append({"model": name, "dims": [d], "measures": [m], "rows": rows})
                found += 1
                print(f"{name}: {d} x {m} -> {len(rows)} rows")
        if found < per_model:  # e.g. Transactions: its only measure cannot be combined with a dimension
            fallback = [([], [measures[0]])] + [([d], []) for d in dims[:12]]
            for ds, ms in fallback:
                if found == per_model:
                    break
                try:
                    q = (L.semantic_view(name, ds, ms) if ms else
                         f'SELECT * FROM SEMANTIC_VIEW("{name}" DIMENSIONS {ds[0]} AS d0)')
                    rows = L.sql(q + " LIMIT 20")
                except RuntimeError as e:
                    print(f"  skip {name} {ds}/{ms}: {str(e)[:100]}")
                    continue
                if rows:
                    entries.append({"model": name, "dims": ds, "measures": ms, "rows": rows})
                    found += 1
                    print(f"{name}: {ds} x {ms} -> {len(rows)} rows (fallback)")
        if found < per_model:
            raise RuntimeError(f"baseline {name}: only {found} questions answered")
    (HERE / "tests" / "baseline.json").write_text(json.dumps(entries, indent=1) + "\n")


def main(argv: list[str]) -> int:
    cmd, rest = (argv[0] if argv else ""), argv[1:]
    if cmd == "build" and not rest:
        build.main()
        return 0
    if cmd in ("backup", "baseline") and not rest:
        backup() if cmd == "backup" else baseline()
        return 0
    if cmd in ("apply", "verify", "delete") and len(rest) == 1:
        name = rest[0]
        if cmd == "delete":
            print(f"delete {name}: {L.delete_model(name)}")
            return 0
        payload = build.build_model(name)
        if cmd == "apply":
            L.apply_model(payload)
            print(f"applied {name}")
        bad = verify(name, payload)
        print("verify ok" if not bad else "verify FAILED:\n  " + "\n  ".join(bad))
        return 1 if bad else 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
