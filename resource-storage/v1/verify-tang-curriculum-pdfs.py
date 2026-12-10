"""Read-only reconciliation of all 2,622 curriculum PDF references against current private R2 indexes.
Expected names match the exact set in Biz 5b7b320. No downloads of publisher files or archive payloads.
"""
import json,re,collections
from importlib import import_module
r2=import_module("migrate-tang-r2")

def expected(g):
    return {
        "lesson":{f"g{g}l{n:03d}{s}.pdf" for n in range(1,136) for s in ("","a")},
        "unit":{f"g{g}u{n:02d}{s}.pdf" for n in range(1,13) for s in ("","a","pod","poda","bb","bba","a1","a1a","a2","a2a","a3","a3a")+(("sa","saa") if g>=3 and n>=2 else ())},
        "cumulative":{f"g{g}u{r}a3{s}.pdf" for r in ("1-3","4-6","1-6","7-9","10-12","7-12") for s in ("","a")}
    }
def read(key,limit):
    with r2.request(r2.DST,key) as f:b=f.read(limit+1)
    if len(b)>limit:raise ValueError("Index exceeds limit")
    return json.loads(b)

def inspect(g):
    collection="tang-grade-"+("k" if g==0 else str(g))
    prefix="resource-storage/"+collection+"/"
    p=read(prefix+"latest.json",4096);v=p["version"]
    assert p.get("schema")==1 and p.get("collection")==collection and re.fullmatch(r"[0-9a-f]{64}",v)
    idx=read(prefix+v+"/index.json",2*1024*1024)
    size=idx["archiveSize"];assert idx["collection"]==collection and idx["version"]==v and idx["schema"]==1
    objects={x["key"]:x for x in r2.objects(r2.DST,prefix+v+"/")}
    assert objects[prefix+v+"/archive.zip"]["size"]==size
    names=collections.Counter();ranges=[];consolidated=0
    for path,e in idx["entries"].items():
        off,length=e["offset"],e["length"]
        assert type(off)==int and type(length)==int and 0<=off<=off+length<=size
        ranges.append((off,off+length))
        if e["type"]=="application/pdf":
            n=path.rsplit("/",1)[-1].lower();names[n]+=1
            if re.match(r"^\d{2}-.+\.pdf$",n):consolidated+=1
    ranges.sort();assert all(a[1]<=b[0] for a,b in zip(ranges,ranges[1:]))
    counts={k:{"expected":len(s),"exact":sum(names[n]==1 for n in s),"ambiguous":sum(names[n]>1 for n in s),"missing":sum(names[n]==0 for n in s)} for k,s in expected(g).items()}
    assert read(prefix+"latest.json",4096)==p
    return {"grade":g,"pdf_members":sum(names.values()),"consolidated_unit_files":consolidated,**counts}
def main():
    assert sum(len(s) for g in range(6) for s in expected(g).values())==2622
    results=[inspect(g) for g in range(6)]
    for row in results:print(json.dumps(row,separators=(",",":")))
    totals={k:sum(r[t][k] for r in results for t in ("lesson","unit","cumulative")) for k in ("expected","exact","ambiguous","missing")}
    print("TOTAL "+json.dumps(totals,separators=(",",":")))
    print("Unmatched filenames may be contained in consolidated PDFs. No page-level equivalence is inferred.")
if __name__=="__main__":
    main()
