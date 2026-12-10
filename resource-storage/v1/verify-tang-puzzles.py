"""Read-only verification of the current private Tang puzzle release. No PDF or ZIP downloads, no private index artifacts."""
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
def main():
    p=read(PREFIX+"latest.json",4096)
    v=p.get("version")
    if p.get("schema")!=1 or p.get("collection")!=COLLECTION or not isinstance(v,str) or not re.fullmatch("[a-f0-9]{64}",v):raise ValueError("Invalid private release pointer")
    root=PREFIX+v+"/"
    index=read(root+"index.json",2*1024*1024)
    size=index.get("archiveSize")
    if index.get("schema")!=1 or index.get("collection")!=COLLECTION or index.get("version")!=v or type(size)!=int or not 0<size<=1024**3:raise ValueError("Index does not match release pointer")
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
    if names!=expected():raise ValueError("Puzzle coverage differs: "+str(len(names&expected()))+" of 950 expected; "+str(len(names-expected()))+" extra")
    if "manifest.json" not in entries:raise ValueError("Manifest missing")
    # Read metadata listing only: the 600 MB archive itself is never fetched.
    with request(query={"prefix":root,"per_page":100}) as r:listing=json.load(r)
    if listing.get("success") is not True or not isinstance(listing.get("result"),list):raise ValueError("R2 metadata listing unavailable")
    files={o.get("key"):o for o in listing["result"]}
    obj=files.get(root+"archive.zip")
    if not obj or obj.get("size")!=size or root+"index.json" not in files:raise ValueError("Stored archive/index metadata does not match")
    print(f"Verified: {len(names)} puzzle PDFs, {len(entries)} indexed entries, {size} archive bytes. 19 weeks; all 475 worksheet/answer pairs. No archive bytes fetched.")
if __name__=="__main__":
    try:main()
    except Exception as e:
        # HTTP errors can include private object paths. Never echo the raw upstream exception.
        if isinstance(e,ValueError):print(str(e))
        else:print("Private R2 verification failed: "+type(e).__name__)
        raise SystemExit(1)
