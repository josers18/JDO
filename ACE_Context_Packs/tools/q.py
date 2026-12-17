import json,subprocess,sys
def sql(s):
    r=subprocess.run(["sf","api","request","rest","/services/data/v68.0/ssot/query-sql","--method","POST","--body",json.dumps({"sql":s}),"--target-org","jdo-gj9q5q"],capture_output=True,text=True)
    try: d=json.loads(r.stdout)
    except Exception: return r.stdout[:200]
    return d['data'] if isinstance(d,dict) and 'data' in d else json.dumps(d)[:300]
