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
