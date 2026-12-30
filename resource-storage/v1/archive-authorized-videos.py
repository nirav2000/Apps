"""Resumable private archive of expressly authorized, provider-supplied MP4 files.

The private R2 queue is the authority; no crawling, HLS extraction, cookies,
playback URL conversion or bypassing login/download restrictions. A Vimeo player
URL is not an authorized download URL. Put approved-queue.json in private R2
only after confirming download/retention rights. Never log signed URLs.
"""
import argparse, hashlib, importlib.util, json, os, re, tempfile, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
HERE=Path(__file__).resolve().parent
r2=None
BASE="tang-video-archive/v1/"
QUEUE=BASE+"approved-queue.json"
LIMIT=250*1024*1024
ID=re.compile(r"[a-z0-9][a-z0-9_-]{0,79}")
def allowed_url(value):
    try:
        u=urllib.parse.urlsplit(value)
        h=(u.hostname or "").lower()
        return u.scheme=="https" and not u.username and not u.password and u.port in (None,443) and not u.fragment and (
            h.endswith(".vimeocdn.com") or h in ("vimeocdn.com","download-video.akamaized.net","progressive-video.akamaized.net","cdn.tangmath.com")
        ) and u.path.lower().endswith(".mp4")
    except (ValueError,TypeError):return False
def read_json(key,temp,limit=2*1024*1024):
    try:
        r2.download(r2.DST,key,temp,limit)
        return json.loads(temp.read_text())
    except urllib.error.HTTPError as e:
        if e.code==404:return None
        raise
def write_json(key,path,value):
    path.write_text(json.dumps(value,separators=(",",":")))
    r2.put(path,key,"application/json")
def sha_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()
def get_file(url,path,limit=LIMIT):
    if not allowed_url(url):raise ValueError("Not an approved direct MP4 URL")
    req=urllib.request.Request(url,headers={"Accept":"video/mp4","User-Agent":"PrivateAuthorizedMediaArchive/1.0"})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=45) as response:
        if response.status!=200 or response.headers.get_content_type()!="video/mp4":
            raise ValueError("Provider did not return a downloadable MP4")
        length=response.headers.get("Content-Length")
        if not length or not length.isdigit() or not 12<=int(length)<=limit:
            raise ValueError("Unknown or unsupported video size")
        total=0
        with path.open("wb") as out:
            while chunk:=response.read(1024*1024):
                total+=len(chunk)
                if total>LIMIT or total>int(length):raise ValueError("Video size mismatch")
                out.write(chunk)
        if total!=int(length):raise ValueError("Incomplete video")
    with path.open("rb") as f:
        if f.read(12)[4:8]!=b"ftyp":raise ValueError("Invalid MP4 container")
    return total,sha_file(path)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def local_only(args):
    """Explicit local mode. Never initialise R2 or persist signed URLs."""
    path=args.local_queue.expanduser()
    data=json.loads(path.read_text())
    items=data.get("items")
    if data.get("schema")!=1 or not isinstance(items,list) or len(items)>2000:
        raise ValueError("Invalid local queue")
    ids=set()
    for item in items:
        ident=item.get("id") if isinstance(item,dict) else None
        if not isinstance(ident,str) or not ID.fullmatch(ident) or ident in ids:
            raise ValueError("Invalid or duplicate media ID")
        ids.add(ident)
    root=args.directory.expanduser()
    if not args.download:
        print("Preview only. No network requests or file writes.")
    elif data.get("enabled") is not True:
        raise SystemExit("Local queue is disabled.")
    else:
        root.mkdir(mode=0o700,parents=True,exist_ok=True)
    print("Local destination:",root)
    attempted=0
    for item in items:
        key=item["id"]
        url=item.get("downloadUrl")
        target=root/(key+".mp4")
        index=root/(key+".json")
        if target.is_symlink() or index.is_symlink():
            raise SystemExit(key+": refusing symlink")
        if target.exists() or index.exists():
            if target.is_file() and index.is_file() and json.loads(index.read_text()).get("sha256")==sha_file(target):
                print(key,"verified, skipping")
                continue
            raise SystemExit(key+": existing file conflict, nothing overwritten")
        if item.get("downloadAuthorized") is not True or not allowed_url(url):
            print(key,"skipped: needs authorised direct MP4")
            continue
        if attempted>=args.limit:break
        attempted+=1
        if not args.download:
            print(key,"ready")
            continue
        try:
            with tempfile.TemporaryDirectory(dir=root,prefix=".tang-") as tmp:
                tmp=Path(tmp)
                part=tmp/"media.part"
                size,digest=get_file(url,part,limit=8*1024**3)
                record=tmp/"status.json"
                record.write_text(json.dumps(dict(id=key,bytes=size,sha256=digest)))
                os.link(part,target)
                os.link(record,index)
                print(key,"saved",size,"bytes")
            time.sleep(1)
        except Exception as exc:
            raise SystemExit(key+": stopped: "+type(exc).__name__) from None


def main():
    global r2
    parser=argparse.ArgumentParser()
    parser.add_argument("--limit",type=int,default=3)
    parser.add_argument("--local-queue",type=Path,help="Local JSON queue, never contacts Cloudflare")
    parser.add_argument("--directory",type=Path,default=Path.home()/"Movies"/"Tang Math")
    parser.add_argument("--download",action="store_true",help="Start approved local downloads (default is preview)")
    parser.add_argument("--r2",action="store_true",help="Explicit legacy cloud workflow only")
    args=parser.parse_args()
    if args.local_queue:
        if args.r2 or not 1<=args.limit<=2000:parser.error("Use local mode alone and a limit of 1–2000")
        return local_only(args)
    if args.download or not args.r2:parser.error("Choose --local-queue FILE for a local preview")
    spec=importlib.util.spec_from_file_location("private_r2",HERE/"migrate-tang-r2.py")
    r2=importlib.util.module_from_spec(spec);spec.loader.exec_module(r2)
    if not 1<=args.limit<=5:raise ValueError("Batch limit must be 1-5")
    with tempfile.TemporaryDirectory(prefix="private-video-archive-") as t:
        root=Path(t);tmp=root/"record.json"
        queue=read_json(QUEUE,tmp)
        if queue is None or queue.get("enabled") is not True:
            print("No enabled private approved download queue. No media requests made.");return
        items=queue.get("items")
        if queue.get("schema")!=1 or not isinstance(items,list) or len(items)>2000:
            raise ValueError("Invalid private approval queue")
        ids=set()
        for item in items:
            if not isinstance(item,dict) or not ID.fullmatch(str(item.get("id",""))) or item["id"] in ids:
                raise ValueError("Invalid or duplicate media ID")
            ids.add(item["id"])
        counts={"completed":0,"already_archived":0,"skipped_unapproved":0,"failed":0}
        for item in items:
            if counts["completed"]+counts["failed"]>=args.limit:break
            if item.get("downloadAuthorized") is not True or not allowed_url(item.get("downloadUrl")):
                counts["skipped_unapproved"]+=1;continue
            ident=item["id"];status_key=BASE+"status/"+ident+".json"
            old=read_json(status_key,tmp)
            if old and old.get("state")=="complete":
                counts["already_archived"]+=1;continue
            mp4=root/"media.mp4";check=root/"verify.mp4"
            try:
                size,digest=get_file(item["downloadUrl"],mp4)
                key=BASE+"files/"+ident+"/"+digest+".mp4"
                r2.put(mp4,key,"video/mp4")
                r2.download(r2.DST,key,check,LIMIT)
                if check.stat().st_size!=size or sha_file(check)!=digest:
                    raise ValueError("Private archive verification failed")
                write_json(status_key,tmp,{"schema":1,"id":ident,"state":"complete","object":key,"bytes":size,"sha256":digest,"completedAt":int(time.time())})
                counts["completed"]+=1
            except urllib.error.HTTPError as e:
                counts["failed"]+=1
                write_json(status_key,tmp,{"schema":1,"id":ident,"state":"retry_required","httpStatus":e.code,"checkedAt":int(time.time())})
                # Do not continue on access denial, redirect or throttling.
                if e.code in (301,302,303,307,308,401,403,429):break
            except (ValueError,OSError,RuntimeError):
                counts["failed"]+=1
                write_json(status_key,tmp,{"schema":1,"id":ident,"state":"retry_required","checkedAt":int(time.time())})
            finally:
                mp4.unlink(missing_ok=True);check.unlink(missing_ok=True)
            time.sleep(1)
        print(json.dumps(counts))
        if counts["failed"]:raise SystemExit(1)
if __name__=="__main__":main()
