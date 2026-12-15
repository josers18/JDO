"""REST client and payload builders for Data Cloud semantic data models (stdlib only)."""
import json
import re
import subprocess
import urllib.error
import urllib.request
from typing import Any

ORG = "jdo-gj9q5q"
SDM_VERSION = "v67.0"
SQL_VERSION = "v66.0"
DIRECTIONS = ("Up", "Down")  # confirmed against the org by the ZZ_Lib_Probe round trip
# Properties an extension model can override (probe_overrides.py, 2026-12-15); see README.
OVERRIDABLE = frozenset({"Description", "Visibility"})
TOKEN_RE = re.compile(r"00D[A-Za-z0-9!._-]{20,}")

_creds: dict[str, tuple[str, str]] = {}


def extract_token(text: str) -> str:
    m = TOKEN_RE.search(text)
    if not m:
        raise RuntimeError("no access token found in sf output")
    return m.group(0)


def token_and_instance(org: str = ORG) -> tuple[str, str]:
    if org not in _creds:
        tok = subprocess.run(
            ["sf", "org", "auth", "show-access-token", "--no-prompt", "-o", org],
            capture_output=True, text=True, check=True).stdout
        info = subprocess.run(
            ["sf", "org", "display", "-o", org, "--json"],
            capture_output=True, text=True, check=True).stdout
        _creds[org] = (extract_token(tok), json.loads(info)["result"]["instanceUrl"])
    return _creds[org]


def api(method: str, path: str, body: dict | None = None) -> tuple[int, Any]:
    token, instance = token_and_instance()
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(instance + path, data=data, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            status, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    if not raw:
        return status, None
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, raw.decode(errors="replace")


def sql(statement: str) -> list[list]:
    status, res = api("POST", f"/services/data/{SQL_VERSION}/ssot/query-sql", {"sql": statement})
    if status >= 300:
        raise RuntimeError(f"query-sql {status}: {res}")
    return res["data"]


def semantic_view(model: str, dims: list[str], measures: list[str], where: str | None = None) -> str:
    d = ", ".join(f"{x} AS d{i}" for i, x in enumerate(dims))
    m = ", ".join(f"{x} AS m{i}" for i, x in enumerate(measures))
    dimensions = f"DIMENSIONS {d} " if dims else ""  # measures-only (grand total) queries are valid
    out = f'SELECT * FROM SEMANTIC_VIEW("{model}" {dimensions}MEASURES {m})'
    return out + (f" WHERE {where}" if where else "")


def dim(api, label, field, description, dtype="Text", visible=True) -> dict:
    return {"apiName": api, "label": label, "description": description,
            "dataObjectFieldName": field, "dataType": dtype, "displayCategory": "Discrete",
            "semanticDataType": "None", "sortOrder": "Ascending", "isVisible": visible}


def meas(api, label, field, description, agg, direction="Up", sentiment=None, decimals=2) -> dict:
    m = {"apiName": api, "label": label, "description": description,
         "dataObjectFieldName": field, "dataType": "Number", "displayCategory": "Continuous",
         "aggregationType": agg, "decimalPlace": decimals, "directionality": direction,
         "semanticDataType": "None", "sortOrder": "None", "isVisible": True}
    if sentiment is not None:
        m["sentiment"] = sentiment
    return m


def data_object(api, label, dmo, description, dims, meas=(), filters=None) -> dict:
    o = {"apiName": api, "label": label, "description": description,
         "dataObjectName": dmo, "dataObjectType": "Dmo", "shouldIncludeAllFields": False,
         "semanticDimensions": list(dims), "semanticMeasurements": list(meas)}
    if filters:
        o["filters"] = list(filters)
        o["filterLogic"] = "1"
    return o


def relationship(api, left, right, left_field, right_field, cardinality) -> dict:
    return {"apiName": api, "label": api, "leftSemanticDefinitionApiName": left,
            "rightSemanticDefinitionApiName": right, "cardinality": cardinality,
            "joinType": "AUTO", "isEnabled": True,
            "criteria": [{"joinOperator": "Equals", "leftFieldType": "TableField",
                          "leftSemanticFieldApiName": left_field,
                          "rightFieldType": "TableField",
                          "rightSemanticFieldApiName": right_field}]}


def calc_dim(api, label, expr, dtype, description) -> dict:
    return {"apiName": api, "label": label, "description": description, "expression": expr,
            "dataType": dtype, "displayCategory": "Discrete", "level": "Row",
            "semanticDataType": "None", "sortOrder": "None", "isVisible": True, "filters": []}


def calc_meas(api, label, expr, description, direction="Up", sentiment=None) -> dict:
    m = {"apiName": api, "label": label, "description": description, "expression": expr,
         "aggregationType": "UserAgg", "totalAggregationType": "UserAgg", "dataType": "Number",
         "decimalPlace": 2, "directionality": direction, "displayCategory": "Continuous",
         "level": "AggregateFunction", "semanticDataType": "None",
         "shouldTreatNullsAsZeros": False, "sortOrder": "None", "isVisible": True, "filters": []}
    if sentiment is not None:
        m["sentiment"] = sentiment
    return m


def distinct_count_meas(api, label, obj_api, field_api, description) -> dict:
    """Distinct count as a calculated measure. `field_api` is the semantic field apiName
    (a dimension or measure on `obj_api`), not the DMO column. A plain CountDistinct measure on
    a Text field is accepted on write but not queryable (row-level), so COUNTD is used."""
    return calc_meas(api, label, f"COUNTD([{obj_api}].[{field_api}])", description)


def merge_business_preferences(existing: str | None, new_lines: list[str]) -> str:
    lines = (existing or "").split("\n") if existing else []
    present = {l.strip() for l in lines}
    for l in new_lines:
        if l.strip() not in present:
            lines.append(l)
            present.add(l.strip())
    return "\n".join(lines)


def _err(status: int, res: Any) -> str:
    return f"{status}: {json.dumps(res) if not isinstance(res, str) else res}"


def apply_model(payload: dict) -> dict:
    path = f"/services/data/{SDM_VERSION}/ssot/semantic/models"
    name = payload["apiName"]
    status, res = api("GET", f"{path}/{name}")
    if status not in (200, 404):
        raise RuntimeError(f"apply_model {name} existence check failed {_err(status, res)}")
    created = status == 404
    status, res = api("POST", path, payload) if created else api("PUT", f"{path}/{name}", payload)
    if status >= 300:  # never delete here: a failed write cannot be shown to have created anything
        raise RuntimeError(f"apply_model {name} failed {_err(status, res)}")
    status, res = api("GET", f"{path}/{name}")
    if status >= 300:
        if created:  # this call created the model, so removing it is safe
            try:
                api("DELETE", f"{path}/{name}")
            except Exception:
                pass
        raise RuntimeError(f"read-back {name} failed {_err(status, res)}")
    return res


def delete_model(api_name: str) -> int:
    return api("DELETE", f"/services/data/{SDM_VERSION}/ssot/semantic/models/{api_name}")[0]


def list_models() -> list[str]:
    names: list[str] = []
    path: str | None = f"/services/data/{SDM_VERSION}/ssot/semantic/models"
    while path:
        status, res = api("GET", path)
        if status >= 300:
            raise RuntimeError(f"list_models {_err(status, res)}")
        names += [m["apiName"] for m in res["items"]]
        path = res.get("nextPageUrl")
    return names
