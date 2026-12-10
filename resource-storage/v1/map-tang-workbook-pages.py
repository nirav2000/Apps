"""Derive private saved workbook navigation metadata from verified archive bytes.
No private filenames or PDF text leave the runner. Only hashes, page ranges and counts.
A related saved workbook is not evidence of exact equivalence to a missing source PDF.
"""
import json,re,hashlib,tempfile,zipfile,subprocess,collections
from pathlib import Path,PurePosixPath
from importlib import import_module
r2=import_module("migrate-tang-r2")

def textpages(data,root):
    p=root/"member.pdf";p.write_bytes(data)
    info=subprocess.run(["pdfinfo",str(p)],capture_output=True,check=True,timeout=20).stdout.decode("utf-8","replace")
    count=int(re.search(r"^Pages:\s+(\d+)",info,re.M).group(1))
    proc=subprocess.run(["pdftotext","-layout",str(p),"-"],capture_output=True,check=True,timeout=40)
    pages=proc.stdout.decode("utf-8","replace").split("\f")
    if len(pages)==count+1 and not pages[-1].strip():pages.pop()
    assert len(pages)==count
    return pages

def ids(page):
    return [int(n) for n in re.findall(r"\bLesson\s+(\d{1,3})\b",page,re.I)]

def norm(name):
    return " ".join(re.findall(r"[a-z0-9]+",name.lower()))

def read(key,limit):
    with r2.request(r2.DST,key) as f:b=f.read(limit+1)
    if len(b)>limit:raise ValueError("metadata limit")
    return json.loads(b)

def main():
    with tempfile.TemporaryDirectory(prefix="tang-workbook-map-") as tmp:
        root=Path(tmp)
        for g in range(6):
            collection="tang-grade-"+("k" if g==0 else str(g));prefix="resource-storage/"+collection+"/"
            pointer=read(prefix+"latest.json",4096);v=pointer["version"]
            assert re.fullmatch("[a-f0-9]{64}",v) and pointer["collection"]==collection
            index=read(prefix+v+"/index.json",2*1024*1024)
            size=index["archiveSize"];assert index["collection"]==collection and index["version"]==v and 0<size<100*1024*1024
            archive=root/"grade.zip";r2.download(r2.DST,prefix+v+"/archive.zip",archive,size)
            with archive.open("rb") as f:assert hashlib.file_digest(f,"sha256").hexdigest()==v
            result=[];seen=set();other=collections.Counter();errors=[]
            with zipfile.ZipFile(archive) as z:
                assert z.testzip() is None
                members={path:e for path,e in index["entries"].items() if e["type"]=="application/pdf"}
                def item(path,role,data=None,pages=None):
                    if data is None:data=z.read(path)
                    if pages is None:pages=textpages(data,root)
                    return {"role":role,"pathHash":hashlib.sha256(path.encode()).hexdigest(),"sha256":hashlib.sha256(data).hexdigest(),"bytes":len(data),"pages":len(pages)}
                for path in members:
                    if norm(PurePosixPath(path).name)!="student workbook pdf":continue
                    data=z.read(path);pages=textpages(data,root);ns=list(dict.fromkeys(ids(pages[1]))) if len(pages)>2 else []
                    if not ns or ns!=list(range(ns[0],ns[-1]+1)) or not 1<=ns[0]<=ns[-1]<=135 or len(pages)!=2+5*len(ns) or seen.intersection(ns):
                        errors.append({"tocCount":len(ns),"pages":len(pages),"reason":"TOC or page count"});continue
                    matches=0;verified=[];sections=[]
                    for i,n in enumerate(ns):
                        marked=set(ids(pages[5+5*i])); block=pages[2+5*i:7+5*i]; sections.append({"lesson":n,"first":3+5*i,"last":7+5*i,"markers":[ids(p) for p in block],"roles":[{"answer":bool(re.search(r"(?im)^\s*(?:answer(?: key|s)?|solutions)\b",p)),"assessment":bool(re.search(r"(?im)^\s*(?:assessment|unit test|quiz|review)\b",p))} for p in block]})
                        if marked=={n} or (n<10 and marked=={int(str(n)*2)}):matches+=1;verified.append(n)
                    if matches!=len(ns):
                        errors.append({"first":ns[0],"last":ns[-1],"matched":matches,"reason":"lesson end marker"})
                    siblings=[]
                    for candidate in members:
                        if candidate==path or PurePosixPath(candidate).parent!=PurePosixPath(path).parent:continue
                        name=norm(PurePosixPath(candidate).name)
                        role="pod" if ("problem" in name or "problems" in name) and "day" in name else "bb" if "brain" in name and ("builder" in name or "builders" in name) else None
                        if role:
                            data2=z.read(candidate); pp=textpages(data2,root); row2=item(candidate,role,data2,pp); row2["markers"]=[{"page":j+1,"lessons":ids(p),"answer":bool(re.search(r"(?im)^\s*(?:answer(?: key|s)?|solutions)\b",p)),"assessment":bool(re.search(r"(?im)^\s*(?:assessment|unit test|quiz|review)\b",p))} for j,p in enumerate(pp)];siblings.append(row2)
                        else:other["unclassified_sibling"]+=1
                    row=item(path,"workbook",data,pages)
                    row.update({"first":ns[0],"last":ns[-1],"start":3,"stride":5,"endMarkers":matches,"verified":verified,"sections":sections,"related":siblings,
                        "answerKeyHeadings":sum(bool(re.search(r"(?im)^\s*(?:answer key|answers)\s*$",p)) for p in pages)})
                    seen.update(ns);result.append(row)
            result.sort(key=lambda x:x["first"])
            assert read(prefix+"latest.json",4096)==pointer
            print("MAP "+json.dumps({"grade":g,"version":v,"mappedLessons":len(seen),"workbooks":result,"errors":errors,"other":dict(other)},separators=(",",":")),flush=True)
            archive.unlink()
if __name__=="__main__":main()
