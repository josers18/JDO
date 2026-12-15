import pytest
import sdm_lib as L


def test_meas_omits_sentiment_when_none():
    m = L.meas("Rev", "Revenue", "REV__c", "d", "Sum")
    assert "sentiment" not in m
    g = L.meas("Rev", "Revenue", "REV__c", "d", "Sum", sentiment="SentimentTypeUpIsGood")
    assert g["sentiment"] == "SentimentTypeUpIsGood"


def test_relationship_is_auto_join():
    r = L.relationship("A_B", "A", "B", "a_id", "b_id", "ManyToOne")
    assert r["joinType"] == "AUTO"
    assert r["cardinality"] == "ManyToOne"
    c = r["criteria"][0]
    assert (c["leftSemanticFieldApiName"], c["rightSemanticFieldApiName"]) == ("a_id", "b_id")


def test_data_object_filter_has_filter_logic():
    d = L.dim("D", "D", "d__c", "desc")
    flt = [{"fieldApiName": "x"}]
    assert L.data_object("O", "O", "dmo", "desc", [d], filters=flt)["filterLogic"] == "1"
    assert "filterLogic" not in L.data_object("O", "O", "dmo", "desc", [d])


def test_merge_bp_keeps_existing_and_is_idempotent():
    once = L.merge_business_preferences("# a\n# b", ["# b", "# c"])
    assert once == "# a\n# b\n# c"
    assert L.merge_business_preferences(once, ["# b", "# c"]) == once
    assert L.merge_business_preferences(None, ["# x"]) == "# x"


def test_semantic_view_sql():
    sql = L.semantic_view("M", ["D1"], ["M1"], where="D1 = 'x'")
    assert sql == (
        'SELECT * FROM SEMANTIC_VIEW("M" DIMENSIONS D1 AS d0 MEASURES M1 AS m0) '
        "WHERE D1 = 'x'"
    )


def test_token_regex_ignores_table_borders():
    tok = "00Dam0000001abC!AQEAQ.x_y-zABCDEFGHIJKLMNOP"
    table = f"| Access Token |\n+---------+\n| {tok} |\n+---------+\n"
    assert L.extract_token(table) == tok


def test_distinct_count_meas_shape():
    m = L.distinct_count_meas("N", "N", "Obj", "F", "d")
    assert m["expression"] == "COUNTD([Obj].[F])"
    assert m["aggregationType"] == m["totalAggregationType"] == "UserAgg"
    assert m["level"] == "AggregateFunction"


def _fake_api(monkeypatch, responses):
    calls = []

    def fake(method, path, body=None):
        calls.append(method)
        r = responses[method]
        if isinstance(r, Exception):
            raise r
        return r.pop(0) if isinstance(r, list) else r

    monkeypatch.setattr(L, "api", fake)
    return calls


def test_apply_model_unexpected_get_status_writes_nothing(monkeypatch):
    calls = _fake_api(monkeypatch, {"GET": (401, "expired")})
    with pytest.raises(RuntimeError, match="expired"):
        L.apply_model({"apiName": "M"})
    assert calls == ["GET"]


def test_apply_model_failed_post_raises_without_delete(monkeypatch):
    calls = _fake_api(monkeypatch, {"GET": (404, None), "POST": (400, "bad payload")})
    with pytest.raises(RuntimeError, match="bad payload"):
        L.apply_model({"apiName": "M"})
    assert calls == ["GET", "POST"]


def test_apply_model_existing_uses_put(monkeypatch):
    calls = _fake_api(monkeypatch, {"GET": (200, {"apiName": "M"}), "PUT": (200, {})})
    assert L.apply_model({"apiName": "M"}) == {"apiName": "M"}
    assert calls == ["GET", "PUT", "GET"]


def test_apply_model_cleanup_error_does_not_mask_message(monkeypatch):
    calls = _fake_api(monkeypatch, {
        "GET": [(404, None), (500, "readback boom")],
        "POST": (201, {}), "DELETE": OSError("network down")})
    with pytest.raises(RuntimeError, match="readback boom"):
        L.apply_model({"apiName": "M"})
    assert calls == ["GET", "POST", "GET", "DELETE"]


def test_apply_model_failed_readback_of_existing_model_never_deletes(monkeypatch):
    calls = _fake_api(monkeypatch, {"GET": [(200, {"apiName": "M"}), (500, "readback boom")], "PUT": (200, {})})
    with pytest.raises(RuntimeError, match="readback boom"):
        L.apply_model({"apiName": "M"})
    assert calls == ["GET", "PUT", "GET"]


def test_apply_model_failed_readback_of_created_model_deletes_once(monkeypatch):
    calls = _fake_api(monkeypatch, {"GET": [(404, None), (500, "readback boom")],
                                    "POST": (201, {}), "DELETE": (204, None)})
    with pytest.raises(RuntimeError, match="readback boom"):
        L.apply_model({"apiName": "M"})
    assert calls == ["GET", "POST", "GET", "DELETE"]


def test_semantic_view_without_dimensions_is_a_grand_total():
    assert L.semantic_view("M", [], ["M1"]) == 'SELECT * FROM SEMANTIC_VIEW("M" MEASURES M1 AS m0)'
