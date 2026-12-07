"""Publish exact user-captured preview images into private, indexed grade archives.

Use --zip for the original capture. The CI alternative retrieves only the fixed
source URLs recorded in that capture, with no authorization headers or redirects,
and verifies every grade against the captured byte fingerprints before publishing.
Stop on access denial, throttling, corruption or any difference from the capture.
"""
import argparse, concurrent.futures, hashlib, importlib.util, json, os, struct, tempfile, threading, time, urllib.error, urllib.request, zipfile
from pathlib import Path
from pack import digest
HERE=Path(__file__).resolve().parent
MANIFEST=json.loads((HERE/"tang-preview-capture-fingerprints.json").read_text())
SOURCE="https://cdn.tangmath.com/imgs/previews2026/"
PNG=b"\x89PNG\r\n\x1a\n"
SPEC=importlib.util.spec_from_file_location("private_r2",HERE/"migrate-tang-r2.py")
R2=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(R2)
gate=threading.Lock()
stopped=threading.Event()
next_start=0.0
# At most three starts per second across workers. No retries on denial or 429.
def names(grade):
    return [f"g{grade}l{n:03}.png" for n in range(1,136)]
def validate_png(b):
    if len(b)<33 or len(b)>5*1024*1024 or b[:8]!=PNG or b[12:16]!=b"IHDR":
        raise ValueError("Invalid PNG")
    w,h=struct.unpack(">II",b[16:24])
    if not (1<=w<=5000 and 1<=h<=5000):raise ValueError("Invalid dimensions")
def fingerprint(folder,grade):
    h=hashlib.sha256(); size=0
    for n in names(grade):
        b=(folder/n).read_bytes();validate_png(b)
        h.update(n.encode()+b"\0"+hashlib.sha256(b).digest());size+=len(b)
    return h.hexdigest(),size
def verify(folder,record):
    actual,size=fingerprint(folder,record["grade"])
    if actual!=record["sha256"] or size!=record["bytes"]:raise RuntimeError(f"Grade {record['grade']} differs from the uploaded capture; nothing from that grade published")
def fetch_image(n,folder):
    global next_start
    with gate:
        if stopped.is_set():raise RuntimeError("Source import stopped")
        delay=next_start-time.monotonic()
        if delay>0:time.sleep(delay)
        next_start=time.monotonic()+1/3
    try:
        req=urllib.request.Request(SOURCE+n,headers={"Accept":"image/png","User-Agent":"TangPrivateResourceImport/1.0"})
        with urllib.request.build_opener(R2.NoRedirect()).open(req,timeout=30) as r:
            if r.status!=200 or r.headers.get_content_type()!="image/png":raise RuntimeError("Source unavailable or not PNG")
            b=r.read(5*1024*1024+1)
        validate_png(b);(folder/n).write_bytes(b)
    except Exception:
        stopped.set()
        raise
def fill_from_source(folder,grade):
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        tasks=[pool.submit(fetch_image,n,folder) for n in names(grade)]
        try:
            for f in concurrent.futures.as_completed(tasks):f.result()
        except Exception:
            stopped.set()
            for f in tasks:f.cancel()
            raise
def fill_from_zip(folder,grade,source):
    for n in names(grade):
        info=source.getinfo(n)
        if info.file_size>5*1024*1024:raise ValueError("Oversized PNG")
        b=source.read(info);validate_png(b);(folder/n).write_bytes(b)
def existing_exact(folder,record):
    """Skip already-published exact grade, using only private R2 readback."""
    c="tang-images-"+str(record["grade"]);prefix="resource-storage/"+c+"/"
    try:
        p=folder/"pointer.json";R2.download(R2.DST,prefix+"latest.json",p,4096)
        pointer=json.loads(p.read_text());p.unlink()
        v=pointer["version"]
        if len(v)!=64 or any(x not in "0123456789abcdef" for x in v):raise ValueError("Bad pointer")
        archive=folder/"existing.zip";R2.download(R2.DST,prefix+v+"/archive.zip",archive,16*1024*1024)
        if digest(archive)!=v:raise RuntimeError("Existing archive corrupt")
        with zipfile.ZipFile(archive) as z:fill_from_zip(folder,record["grade"],z)
        archive.unlink();verify(folder,record)
        ix=folder/"existing-index.json";R2.download(R2.DST,prefix+v+"/index.json",ix,2*1024*1024);idx=json.loads(ix.read_text());ix.unlink()
        if set(idx["entries"])!=set(names(record["grade"])) or idx["version"]!=v:raise RuntimeError("Existing index invalid")
        return True
    except urllib.error.HTTPError as e:
        if e.code!=404:raise
    except (ValueError,KeyError,zipfile.BadZipFile,RuntimeError):
        pass
    for p in folder.iterdir():p.unlink()
    return False
def main():
    ap=argparse.ArgumentParser()
    mode=ap.add_mutually_exclusive_group(required=True);mode.add_argument("--zip",type=Path);mode.add_argument("--verified-source",action="store_true")
    args=ap.parse_args()
    z=None
    if args.zip:
        if args.zip.stat().st_size!=MANIFEST["sourceArchiveBytes"] or digest(args.zip)!=MANIFEST["sourceArchiveSHA256"]:raise RuntimeError("The selected ZIP differs from the verified capture")
        z=zipfile.ZipFile(args.zip)
    total=0
    try:
        with tempfile.TemporaryDirectory(prefix="tang-capture-private-") as t:
            root=Path(t);out=root/"out"
            for record in MANIFEST["grades"]:
                g=record["grade"];folder=root/str(g);folder.mkdir()
                if existing_exact(folder,record):
                    print(f"Grade {g}: 135 matching images already verified in R2",flush=True);total+=135;continue
                if z:fill_from_zip(folder,g,z)
                else:fill_from_source(folder,g)
                verify(folder,record)
                total+=R2.publish(folder,out,"tang-images-"+str(g))
                print(f"Grade {g}: verified byte-for-byte against user capture",flush=True)
            if total!=810:raise RuntimeError("Unexpected image count")
        print(json.dumps({"verified_images":total,"grades":6,"source":"uploaded ZIP" if z else "hash-matched original source URLs"}),flush=True)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:f.write(f"## Worked examples\n\n{total}/810 PNG images, six grades; byte fingerprints match the uploaded capture. Private R2 only.\n")
    finally:
        if z:z.close()
if __name__=="__main__":main()
