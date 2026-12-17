import json,subprocess,sys
def sql(s):
    r=subprocess.run(["sf","api","request","rest","/services/data/v68.0/ssot/query-sql","--method","POST","--body",json.dumps({"sql":s}),"--target-org","jdo-gj9q5q"],capture_output=True,text=True)
    try: return json.loads(r.stdout)
    except Exception: return {"err":r.stdout[:200]+r.stderr[:200]}
for t in sys.argv[1:]:
    d=sql(f"SELECT * FROM {t} LIMIT 1")
    if not isinstance(d,dict) or 'metadata' not in d: print("==",t,"ERR",str(d)[:300]); continue
    cols=[m['name'] for m in d['metadata'] if not m['name'].startswith(('KQ_','DataSource','InternalOrg','ssot__DataSource','ssot__InternalOrg','cdp_sys'))]
    q="SELECT COUNT(*) AS total, "+", ".join(f'COUNT("{c}") AS c{i}' for i,c in enumerate(cols))+f" FROM {t}"
    r=sql(q)
    if not isinstance(r,dict) or 'data' not in r: print("==",t,"COUNT ERR",str(r)[:200]); continue
    row=r['data'][0]
    print("==",t,"rows",row[0])
    print("  "+"  ".join(f"{c.replace('__c','')}={row[i+1]}" for i,c in enumerate(cols)))
