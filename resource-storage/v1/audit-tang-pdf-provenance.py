"""Read-only provenance inventory for Tang curriculum PDFs.
Only Tang-related filenames, aggregate counts and metadata are reported. No PDF
bytes, unrelated object names, credentials, or archive content are exported.
All original objects and immutable indexed archives are preserved.
"""
import json, re, zipfile, tempfile, hashlib, collections, os
from pathlib import Path
from importlib import import_module
r2=import_module("migrate-tang-r2")
PDF=re.compile(r"^g[0-5](?:l\d{3}a?|u(?:\d{2}(?:a[123]a?|sa[ a]?|poda?|bba?|a)?|\d{1,2}-\d{1,2}a3a?))\.pdf$",re.I)
def basename(key):
    return key.rsplit("/",1)[-1].lower()
def expected():
    names=set()
    for g in range(6):
        for l in range(1,136):
            for s in ("","a"):names.add(f"g{g}l{l:03d}{s}.pdf")
        for u in range(1,13):
            for s in ("","a","pod","poda","bb","bba","a1","a1a","a2","a2a","a3","a3a")+(("sa","saa") if g>=3 and u>=2 else ()):
                names.add(f"g{g}u{u:02d}{s}.pdf")
        for span in ("1-3","4-6","1-6","7-9","10-12","7-12"):
            for s in ("","a"):names.add(f"g{g}u{span}a3{s}.pdf")
    assert len(names)==2622
    return names
EXPECTED=expected()
def read_json(bucket,key,limit=4*1024*1024):
    with r2.request(bucket,key) as f:b=f.read(limit+1)
    if len(b)>limit:raise ValueError("Oversize index")
    return json.loads(b)
def bucket_names():
    # Inventory names only; never read unrelated object payloads.
    import urllib.request, urllib.parse
    url="https://api.cloudflare.com/client/v4/accounts/"+urllib.parse.quote(os.environ["CLOUDFLARE_ACCOUNT_ID"],safe="")+"/r2/buckets"
    cursor=None;out=[]
    for _ in range(20):
        q={"per_page":100}
        if cursor:q["cursor"]=cursor
        with r2.opener.open(urllib.request.Request(url+"?"+urllib.parse.urlencode(q),headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_API_TOKEN"]}),timeout=60) as f:d=json.load(f)
        assert d["success"] is True
        out.extend(x["name"] for x in d["result"]["buckets"])
        cursor=d["result"].get("cursor") or (d.get("result_info") or {}).get("cursor")
        if not cursor: return sorted(set(out))
    raise RuntimeError("Bucket list pagination limit")
def type_of(name):
    n=name.lower()
    if n in EXPECTED:return "exact-curriculum"
    if "teacher guide" in n.replace("-"," ") or "lesson notes" in n.replace("-"," "):return "guide"
    if "answer" in n or "key" in n or "solution" in n:return "answer-name"
    if "assessment" in n or "test prep" in n or "cumulative" in n:return "assessment-name"
    if "student workbook" in n:return "student-workbook"
    if "brain builder" in n:return "brain-builder"
    if "problem" in n and "day" in n:return "problem-of-day"
    return "other"
def main():
    try:
        bs=bucket_names()
        print("BUCKETS "+json.dumps({"accountBucketCount":len(bs),"tangNamed":[b for b in bs if "tang" in b.lower()],"scope":"all account bucket object metadata; only identified Tang archives inspected"}),flush=True)
    except Exception as e:
        bs=[]
        print("BUCKET_LIST_UNAVAILABLE "+type(e).__name__,flush=True)
    exact=set();errors=[]
    for bucket in sorted(set([r2.SRC,r2.DST]+bs)):
        try:
            objs=r2.objects(bucket,"")
        except Exception as e:
            errors.append({"bucket":bucket,"error":type(e).__name__});continue
        relevant=[o for o in objs if "tang" in o["key"].lower() or basename(o["key"]) in EXPECTED or "tang" in bucket.lower()]
        direct=[o for o in objs if basename(o["key"]) in EXPECTED]
        exact.update(basename(o["key"]) for o in direct)
        print("OBJECTS "+json.dumps({"bucket":bucket,"objects":len(objs),"tangObjects":len(relevant),"directExact":[basename(o["key"]) for o in direct],"tangPdfObjects":sum(o["key"].lower().endswith(".pdf") for o in relevant),"tangZipObjects":sum(o["key"].lower().endswith(".zip") for o in relevant)}),flush=True)
        if relevant:
            # Audit retained original grade/assessment ZIPs independently, wherever stored.
            with tempfile.TemporaryDirectory(prefix="tang-source-audit-") as temp:
                for o in relevant:
                    k=o["key"];n=basename(k)
                    if not n.endswith(".zip") or not re.search(r"tang[-_ ]math.*(?:grade|answer|assess|curriculum)",n):continue
                    if o["size"]>100*1024*1024:
                        errors.append({"bucket":bucket,"archive":n,"error":"size bound"});continue
                    path=Path(temp)/"original.zip";r2.download(bucket,k,path,o["size"])
                    with zipfile.ZipFile(path) as z:
                        pdfs=[basename(i.filename) for i in z.infolist() if not i.is_dir() and i.filename.lower().endswith(".pdf")]
                        hits=sorted(set(pdfs)&EXPECTED);exact.update(hits)
                        print("ORIGINAL_ZIP "+json.dumps({"archive":n,"pdfs":len(pdfs),"roles":dict(collections.Counter(type_of(p) for p in pdfs)),"exact":hits}),flush=True)
                    path.unlink()
        # Include every retained Tang version, not just the current pointer.
        indices=[o for o in objs if o["key"].startswith("resource-storage/") and o["key"].endswith("/index.json")]
        for o in indices:
            k=o["key"];parts=k.split("/");collection=parts[1] if len(parts)==4 else ""
            if not collection or o["size"]>4*1024*1024:continue
            try:idx=read_json(bucket,k)
            except Exception as e:
                if "tang" in collection.lower():errors.append({"collection":collection,"error":type(e).__name__})
                continue
            names=[basename(p) for p in idx.get("entries",{}) if p.lower().endswith(".pdf")]
            hits=sorted(set(names)&EXPECTED);exact.update(hits)
            if collection=="tang-grade-pre-k":
                expected_files=12
                members=[(p,e) for p,e in idx.get("entries",{}).items() if basename(p) in ("blank-copy.pdf","answer-key.pdf")]
                if len(members)!=expected_files:errors.append({"collection":collection,"error":"Pre-K members differ"})
                else:
                    with tempfile.TemporaryDirectory(prefix="tang-prek-verify-") as temp:
                        zpath=Path(temp)/"archive.zip";archive_key=k.rsplit("/",1)[0]+"/archive.zip"
                        r2.download(bucket,archive_key,zpath,100*1024*1024)
                        assert hashlib.file_digest(zpath.open("rb"),"sha256").hexdigest()==idx["version"]
                        with zipfile.ZipFile(zpath) as z:
                            files=[]
                            for p,e in members:
                                data=z.read(p);assert len(data)==e["length"]
                                files.append({"pathHash":hashlib.sha256(p.encode()).hexdigest(),"sha256":hashlib.sha256(data).hexdigest(),"bytes":len(data)})
                            print("PREK_MEMBERS "+json.dumps(sorted(files,key=lambda f:f["pathHash"]),separators=(",",":")),flush=True)
            if "tang" in collection.lower() or hits:
                print("INDEX "+json.dumps({"collection":collection,"version":idx.get("version"),"pdfs":len(names),"roles":dict(collections.Counter(type_of(p) for p in names)),"exact":hits}),flush=True)
    print("TOTAL "+json.dumps({"expected":len(EXPECTED),"exactFound":len(exact),"exactNames":sorted(exact),"errors":errors}),flush=True)
if __name__=="__main__":main()
