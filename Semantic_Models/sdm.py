"""CLI: build | apply <model> | verify <model> | delete <model>."""
import html
import sys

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


def main(argv: list[str]) -> int:
    cmd, rest = (argv[0] if argv else ""), argv[1:]
    if cmd == "build" and not rest:
        build.main()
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
