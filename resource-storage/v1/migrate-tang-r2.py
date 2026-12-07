"""Copy only existing Tang private R2 objects to indexed archives. Never delete source objects.
Requires the existing GitHub Actions Cloudflare token; no private data is committed or uploaded as artifacts.
"""
import hashlib,json,os,re,shutil,subprocess,tempfile,urllib.request,urllib.parse,urllib.error,zipfile
from pathlib import Path
from pack import pack,digest,check_path
SRC="apps-monitor-data"
DST="shared-resource-storage-private"
PREFIX="_app-monitor/v2/private/tang/"
GRADES=["Pre-K","K","1","2","3","4","5"]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect())
def request(bucket, key=None, query=None):
    account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
    token=os.environ["CLOUDFLARE_API_TOKEN"]
    u="https://api.cloudflare.com/client/v4/accounts/"+urllib.parse.quote(account,safe="")+"/r2/buckets/"+bucket+"/objects"
    if key is not None:u+="/"+urllib.parse.quote(key,safe="/")
    if query:u+="?"+urllib.parse.urlencode(query)
    return opener.open(urllib.request.Request(u,headers={"Authorization":"Bearer "+token}),timeout=120)
def objects(bucket,prefix):
    cursor=None;results=[]
    for _ in range(20):
        q={"prefix":prefix,"per_page":1000}
        if cursor:q["cursor"]=cursor
        with request(bucket,query=q) as r:d=json.load(r)
        if d.get("success") is not True or not isinstance(d.get("result"),list):raise RuntimeError("R2 listing unsuccessful")
        results.extend(x for x in d["result"] if x.get("key","").startswith(prefix))
        cursor=(d.get("result_info") or {}).get("cursor")
        if not cursor:return results
    raise RuntimeError("Unexpected R2 pagination")
def download(bucket,key,path,limit=100*1024*1024):
    n=0
    with request(bucket,key) as r,path.open("wb") as f:
        etag=r.headers.get("ETag","").strip('"')
        while chunk:=r.read(1024*1024):
            n+=len(chunk)
            if n>limit:raise RuntimeError("Source object exceeds migration limit")
            f.write(chunk)
    return etag
def put(path,key,kind):
    subprocess.run(["npx","wrangler","r2","object","put",DST+"/"+key,"--remote","--file",str(path),"--content-type",kind],check=True,stdout=subprocess.DEVNULL)
def publish(folder,out,collection):
    target=pack(folder,out,collection)
    version=target.name
    archive=target/"archive.zip";index=target/"index.json"
    prefix="resource-storage/"+collection+"/"+version+"/"
    existing={o["key"]:o for o in objects(DST,prefix)}
    if prefix+"archive.zip" not in existing:put(archive,prefix+"archive.zip","application/zip")
    # Full read-back once at publishing time; never at viewing time.
    verify=target/"verify.zip"
    etag=download(DST,prefix+"archive.zip",verify,300*1024*1024)
    if digest(verify)!=version or not re.fullmatch(r"[a-f0-9]{32}(?:-\d+)?",etag):
        raise RuntimeError("Stored archive integrity verification failed")
    verify.unlink()
    idx=json.loads(index.read_text());idx["archiveETag"]=etag
    index.write_text(json.dumps(idx,separators=(",",":"),ensure_ascii=False))
    if prefix+"index.json" in existing:
        previous=target/"previous.json";download(DST,prefix+"index.json",previous,2*1024*1024)
        old=json.loads(previous.read_text())
        if old!=idx:raise RuntimeError("Refusing to overwrite an existing immutable index")
        previous.unlink()
    else:put(index,prefix+"index.json","application/json")
    check=target/"check.json";download(DST,prefix+"index.json",check,2*1024*1024)
    if json.loads(check.read_text())!=idx:raise RuntimeError("Stored index verification failed")
    check.unlink()
    put(out/collection/"latest.json","resource-storage/"+collection+"/latest.json","application/json")
    download(DST,"resource-storage/"+collection+"/latest.json",check,4096)
    if json.loads(check.read_text())["version"]!=version:raise RuntimeError("Latest pointer verification failed")
    print(f"{collection}: {len(idx['entries'])} entries; {archive.stat().st_size} bytes; verified",flush=True)
    return len(idx["entries"])
def unpack(source,folder):
    total=0
    with zipfile.ZipFile(source) as z:
        for info in z.infolist():
            if info.is_dir():continue
            name=check_path(info.filename)
            if (info.external_attr>>16)&0o170000==0o120000:raise RuntimeError("Symlinks not allowed")
            total+=info.file_size
            if total>250*1024*1024:raise RuntimeError("Archive expansion exceeds migration limit")
            p=folder/name
            p.parent.mkdir(parents=True,exist_ok=True)
            with z.open(info) as src,p.open("xb") as dst:shutil.copyfileobj(src,dst,1024*1024)
def main():
    files={o["key"][len(PREFIX+"files/"):]:o for o in objects(SRC,PREFIX+"files/")}
    previews=[o for o in objects(SRC,PREFIX+"images/") if re.fullmatch(r"g[0-5]l\d{3}\.png",o["key"][len(PREFIX+"images/"):])]
    counts={"grade_zips_found":0,"guides_found":0,"previews_found":len(previews),"collections_published":0,"entries_published":0}
    with tempfile.TemporaryDirectory(prefix="private-tang-migration-") as temp:
        root=Path(temp);out=root/"out"
        for g in GRADES:
            name="Tang-Math-Grade-"+g+".zip";guide="Tang-Math-Pre-K-Lesson-Notes.pdf" if g=="Pre-K" else "Tang-Math-"+g+"-Teacher-Guide.pdf"
            if name not in files and guide not in files:continue
            folder=root/("grade-"+g);folder.mkdir()
            if name in files:
                source=root/name;download(SRC,PREFIX+"files/"+name,source)
                unpack(source,folder);source.unlink();counts["grade_zips_found"]+=1
            if guide in files:
                p=folder/guide
                if not p.exists():download(SRC,PREFIX+"files/"+guide,p)
                counts["guides_found"]+=1
            counts["entries_published"]+=publish(folder,out,"tang-grade-"+g.lower())
            counts["collections_published"]+=1
        for g in range(6):
            group=[o for o in previews if o["key"][len(PREFIX+"images/"):].startswith("g"+str(g))]
            if not group:continue
            # Never replace an existing indexed image release with a legacy partial cache.
            collection="tang-images-"+str(g)
            if any(x["key"]=="resource-storage/"+collection+"/latest.json" for x in objects(DST,"resource-storage/"+collection+"/latest.json")):continue
            if len(group)!=135:continue
            folder=root/("images-"+str(g));folder.mkdir()
            for o in group:
                p=folder/o["key"].split("/")[-1];download(SRC,o["key"],p,5*1024*1024)
                with p.open("rb") as f:
                    if f.read(8)!=b"\x89PNG\r\n\x1a\n":raise RuntimeError("Unexpected image format")
            counts["entries_published"]+=publish(folder,out,"tang-images-"+str(g))
            counts["collections_published"]+=1
    print(json.dumps(counts),flush=True)
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
        f.write("## Private Tang migration\n\n")
        for k,v in counts.items():f.write("- "+k.replace("_"," ").capitalize()+": "+str(v)+"\n")
        f.write("\nSource objects preserved. Missing source files are not fabricated or fetched from the publisher.\n")
if __name__=="__main__":main()
