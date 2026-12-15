"""Throwaway probe: which properties can an extension model override? Run once; result is in README."""
import json

import sdm_lib as L

DMO, DIM_F, MEAS_F = "ssot__Account__dlm", "ssot__Name__c", "ssot__AnnualRevenueAmount__c"
PATH = f"/services/data/{L.SDM_VERSION}/ssot/semantic/models"


def model(name, objects, bp, base=None):
    m = {"apiName": name, "label": name, "description": "probe", "dataspace": "default",
         "queryUnrelatedDataObjects": "Union", "semanticDataObjects": objects,
         "semanticRelationships": [], "businessPreferences": bp}
    if base:
        m["baseModels"] = [{"apiName": base}]
    return m


def obj(d, m, ext=False):
    o = L.data_object("Account", "Account", DMO, "base obj" if not ext else "ext obj", [d], [m])
    if ext:
        o["baseModelApiName"] = "ZZ_Probe_Base"
        o["semanticOverridePolicyType"] = "Merge"
    return o


def main():
    try:
        d0 = L.dim("Acct_Name", "Name", DIM_F, "base dim", visible=True)
        m0 = L.meas("Emp", "Employees", MEAS_F, "base meas", "Sum", sentiment="SentimentTypeUpIsGood")
        L.apply_model(model("ZZ_Probe_Base", [obj(d0, m0)], "# base rule"))
        d1 = L.dim("Acct_Name", "Name", DIM_F, "base dim", visible=False)
        d1.update(overriddenProperties=["Visibility"], semanticOverridePolicyType="Merge")
        m1 = L.meas("Emp", "Employees", MEAS_F, "base meas", "Sum", sentiment="SentimentTypeUpIsBad")
        m1.update(overriddenProperties=["Sentiment"], semanticOverridePolicyType="Merge")
        res = L.apply_model(model("ZZ_Probe_Ext", [obj(d1, m1, True)], "# ext rule", base="ZZ_Probe_Base"))
        o = next(x for x in res["semanticDataObjects"] if x["apiName"] == "Account")
        print("RAW merged dim:", json.dumps({k: o["semanticDimensions"][0].get(k) for k in ("apiName", "isVisible")}))
        print("RAW merged meas:", json.dumps({k: o["semanticMeasurements"][0].get(k) for k in ("apiName", "sentiment")}))
        print("RAW merged businessPreferences:", json.dumps(res.get("businessPreferences")))
    finally:
        for n in ("ZZ_Probe_Ext", "ZZ_Probe_Base"):
            try:
                print("delete", n, L.delete_model(n))
            except Exception as e:
                print("delete failed", n, type(e).__name__)


if __name__ == "__main__":
    main()
