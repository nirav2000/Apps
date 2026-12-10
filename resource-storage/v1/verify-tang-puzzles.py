"""Read-only verification of private Tang puzzle and missing-curriculum releases. No PDF or ZIP downloads or private index artifacts."""
import json, os, re, urllib.request, urllib.parse
BUCKET="shared-resource-storage-private"
COLLECTION="rd-tang-math-puzzles-2026"
PREFIX="resource-storage/"+COLLECTION+"/"
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
OPENER=urllib.request.build_opener(NoRedirect())
def request(key=None,query=None):
    base="https://api.cloudflare.com/client/v4/accounts/"+urllib.parse.quote(os.environ["CLOUDFLARE_ACCOUNT_ID"],safe="")+"/r2/buckets/"+BUCKET+"/objects"
    if key is not None:base+="/"+urllib.parse.quote(key,safe="/")
    if query:base+="?"+urllib.parse.urlencode(query)
    return OPENER.open(urllib.request.Request(base,headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_API_TOKEN"]}),timeout=45)
def read(key,limit):
    with request(key) as r:
        b=r.read(limit+1)
    if len(b)>limit:raise ValueError("Metadata exceeds limit")
    return json.loads(b)
def expected():
    return {f"{week:02d}{pack}{grade}{answer}.pdf" for week in range(1,20) for pack,count in (("tt1",6),("tt2",6),("tt3",6),("ww1",7)) for grade in range(count) for answer in ("","a")}
def expected_missing():
    lesson={f"g{g}l{n:03d}a.pdf" for g in range(6) for n in range(1,136)}
    unit={f"g{g}u{n:02d}{s}.pdf" for g in range(6) for n in range(1,13) for s in ("a","poda","bba","a1","a1a","a2","a2a","a3","a3a")+(("sa","saa") if g>=3 and n>=2 else ())}
    cumulative={f"g{g}u{r}a3{s}.pdf" for g in range(6) for r in ("1-3","4-6","1-6","7-9","10-12","7-12") for s in ("","a")}
    names=lesson|unit|cumulative
    assert len(names)==1596
    return names

def verify(collection,wanted,expected_size=None):
    prefix="resource-storage/"+collection+"/"
    p=read(prefix+"latest.json",4096)
    v=p.get("version")
    if p.get("schema")!=1 or p.get("collection")!=collection or not isinstance(v,str) or not re.fullmatch("[a-f0-9]{64}",v):raise ValueError("Invalid private release pointer")
    root=prefix+v+"/"
    index=read(root+"index.json",2*1024*1024)
    size=index.get("archiveSize")
    if index.get("schema")!=1 or index.get("collection")!=collection or index.get("version")!=v or type(size)!=int or not 0<size<=1024**3:raise ValueError("Index does not match release pointer")
    entries=index.get("entries")
    if not isinstance(entries,dict):raise ValueError("Invalid entries")
    names=set();ranges=[]
    for name,e in entries.items():
        off,length=e.get("offset"),e.get("length")
        if type(off)!=int or type(length)!=int or off<0 or length<=0 or off+length>size:raise ValueError("Invalid byte range")
        ranges.append((off,off+length))
        if e.get("type")=="application/pdf":
            n=name.rsplit("/",1)[-1].lower()
            if n in names:raise ValueError("Duplicate PDF name")
            names.add(n)
    ranges.sort()
    if any(a[1]>b[0] for a,b in zip(ranges,ranges[1:])):raise ValueError("Overlapping resource ranges")
    if names!=wanted:raise ValueError("Coverage differs: "+str(len(names&wanted))+" of "+str(len(wanted))+" expected; "+str(len(names-wanted))+" extra")
    if len(entries)!=len(wanted)+1:raise ValueError("Unexpected additional or missing indexed entries")
    if expected_size is not None and size!=expected_size:raise ValueError("Archive size differs from owner-reported upload")
    if "manifest.json" not in entries:raise ValueError("Manifest missing")
    # Read metadata listing only: the 600 MB archive itself is never fetched.
    with request(query={"prefix":root,"per_page":100}) as r:listing=json.load(r)
    if listing.get("success") is not True or not isinstance(listing.get("result"),list):raise ValueError("R2 metadata listing unavailable")
    files={o.get("key"):o for o in listing["result"]}
    obj=files.get(root+"archive.zip")
    if not obj or obj.get("size")!=size or root+"index.json" not in files:raise ValueError("Stored archive/index metadata does not match")
    if read(prefix+"latest.json",4096)!=p:raise ValueError("Release changed during verification")
    print(f"Verified {collection}: {len(names)} PDFs, {len(entries)} indexed entries, {size} archive bytes. No archive bytes fetched.")

def main():
    verify(COLLECTION,expected())
    verify("rd-tang-math-missing-pdfs-2026",expected_missing(),915121790)
    # Match the established curl-based worker check rather than urllib's default client.
    # A successful anonymous response must never be accepted.
    import subprocess
    url="https://shared-resource-storage.nirav2000-github.workers.dev/resources/v1/rd-tang-math-missing-pdfs-2026/latest"
    result=subprocess.run(["curl","-sS","--max-time","15","-o","/dev/null","-w","%{http_code}","-H","Origin: https://nirav2000.github.io",url],capture_output=True,text=True,timeout=20)
    status=result.stdout.strip()
    if result.returncode or status!="401":raise ValueError("New collection authentication challenge: HTTP "+(status if re.fullmatch(r"[0-9]{3}",status) else "unavailable"))
    print("New collection unauthenticated access: 401.")

if __name__=="__main__":
    try:main()
    except Exception as e:
        # HTTP errors can include private object paths. Never echo the raw upstream exception.
        if isinstance(e,ValueError):print(str(e))
        else:print("Private R2 verification failed: "+type(e).__name__)
        raise SystemExit(1)
