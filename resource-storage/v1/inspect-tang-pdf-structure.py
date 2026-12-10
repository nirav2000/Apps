"""Read-only structural examination of the owner-saved curriculum PDFs.
No original site requests, no private content or filenames logged, no R2 writes.
Only report aggregate counts of printed lesson identifiers and saved-document structure.
"""
import json,re,collections,hashlib,tempfile,zipfile,subprocess
from pathlib import Path
from importlib import import_module
r2=import_module("migrate-tang-r2")
def main():
    with tempfile.TemporaryDirectory(prefix="tang-pdf-structure-") as tmp:
        root=Path(tmp)
        for g in range(6):
            collection="tang-grade-"+("k" if g==0 else str(g));prefix="resource-storage/"+collection+"/"
            def read(key,limit):
                with r2.request(r2.DST,key) as f:b=f.read(limit+1)
                if len(b)>limit:raise ValueError("metadata limit")
                return json.loads(b)
            pointer=read(prefix+"latest.json",4096);v=pointer["version"]
            assert re.fullmatch("[a-f0-9]{64}",v) and pointer["collection"]==collection
            index=read(prefix+v+"/index.json",2*1024*1024)
            size=index["archiveSize"];assert index["collection"]==collection and index["version"]==v and 0<size<100*1024*1024
            archive=root/"grade.zip";r2.download(r2.DST,prefix+v+"/archive.zip",archive,size)
            with archive.open("rb") as f:assert hashlib.file_digest(f,"sha256").hexdigest()==v
            counts=collections.Counter();ids=set();categories=collections.Counter();ranges=collections.Counter();shapes=collections.Counter();lesson_patterns=[]
            with zipfile.ZipFile(archive) as z:
                assert z.testzip() is None
                for path,e in index["entries"].items():
                    if e["type"]!="application/pdf":continue
                    data=z.read(path);assert len(data)==e["length"];counts["pdfs"]+=1
                    name=path.rsplit("/",1)[-1].lower()
                    cat=("guide" if "guide" in name else "answer" if "answer" in name or "key" in name else "assessment" if "assessment" in name or "review" in name else "workbook" if "workbook" in name or "student" in name else "unit" if "unit" in name else "other")
                    categories[cat]+=1
                    # Only known structural words and numeric placeholders; no raw paths.
                    words=re.findall(r"[a-z]+|\d+",name)
                    known={"tang","math","grade","g","k","unit","u","workbook","work","book","answer","answers","key","assessment","practice","problem","day","daily","pdf","teacher","guide","worksheet","student","review","spiral","tune","up","sheet","test","wb","ak","pod","bb","p","w","a","l","lesson"}
                    shapes[" ".join(w if w in known else "#" if w.isdigit() else "?" for w in words)]+=1
                    p=root/"member.pdf";p.write_bytes(data)
                    proc=subprocess.run(["pdftotext","-layout",str(p),"-"],capture_output=True,timeout=40)
                    if proc.returncode:counts["extract_errors"]+=1;continue
                    pages=proc.stdout.decode("utf-8","replace").split("\f")
                    if pages and not pages[-1].strip():pages.pop()
                    counts["pages"]+=len(pages)
                    docids=set()
                    for page in pages:
                        if not page.strip():counts["no_text_pages"]+=1;continue
                        # Require explicit printed grade+lesson code, never infer from ordinal alone.
                        found={int(n) for n in re.findall(r"\bg"+str(g)+r"l(\d{3})\b",page,re.I)}
                        found|={int(n) for n in re.findall(r"\b(?:Grade\s+"+("K|0" if g==0 else str(g))+r")\s*[-,:·]?\s*(?:Lesson|L)\s*0*(\d{1,3})\b",page,re.I)}
                        found={n for n in found if 1<=n<=135}
                        if len(found)==1:counts["explicit_single_lesson_pages"]+=1;docids|=found;ids|=found
                        elif len(found)>1:counts["ambiguous_pages"]+=1
                        if re.search(r"\bLesson\s+\d{1,3}\b",page,re.I):counts["lesson_word_pages"]+=1
                        if re.search(r"\b(?:answer key|answers)\b",page,re.I):counts["answer_word_pages"]+=1
                    if docids:ranges["documents_with_explicit_lesson_ids"]+=1
                    if cat=="workbook" and g==4:
                        hits=[(i+1, sorted({int(n) for n in re.findall(r"\bLesson\s+(\d{1,3})\b",page,re.I)})) for i,page in enumerate(pages)]
                        hits=[(i,ns) for i,ns in hits if ns]
                        lesson_patterns.append({"numeric_tokens":[int(n) for n in words if n.isdigit()],"pages":len(pages),"lesson_markers":hits[:45]})
                print(json.dumps({"grade":g,"categories":dict(categories),"counts":dict(counts),"explicit_distinct_lessons":len(ids),"document_counts":dict(ranges)},separators=(",",":")),flush=True)
            if g==4: print("STRUCTURE "+json.dumps({"patterns":dict(shapes),"workbooks":lesson_patterns},separators=(",",":")),flush=True)
            archive.unlink()
            assert read(prefix+"latest.json",4096)==pointer
if __name__=="__main__":main()
