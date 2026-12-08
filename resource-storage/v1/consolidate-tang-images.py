"""Consolidate existing exact captured previews into one indexed ZIP_STORED.
Never fetch a new publisher resource. Preserve all grade archives and verify
the original uploaded capture's grade fingerprints before publishing.
"""
import importlib.util, json, os, tempfile, zipfile
from pathlib import Path
from pack import digest
here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("previews",here/"import-tang-previews.py")
preview=importlib.util.module_from_spec(spec);spec.loader.exec_module(preview)
R2=preview.R2
with tempfile.TemporaryDirectory(prefix="tang-images-private-") as temp:
    root=Path(temp);folder=root/"all";folder.mkdir()
    counts=[]
    for record in preview.MANIFEST["grades"]:
        g=record["grade"];grade=root/str(g);grade.mkdir()
        if not preview.existing_exact(grade,record):
            raise RuntimeError(f"Grade {g} has no complete verified private archive; run the existing verified capture import first")
        for name in preview.names(g):
            (grade/name).replace(folder/name)
        counts.append(135)
    if len(list(folder.iterdir()))!=810 or sum(counts)!=810:
        raise RuntimeError("Unexpected image coverage")
    count=R2.publish(folder,root/"packed","tang-images-all")
    if count!=810:raise RuntimeError("Published image count mismatch")
    v=json.loads((root/"packed"/"tang-images-all"/"latest.json").read_text())["version"]
    archive=root/"packed"/"tang-images-all"/v/"archive.zip"
    with zipfile.ZipFile(archive) as z:
        if len(z.infolist())!=810 or any(e.compress_type!=zipfile.ZIP_STORED for e in z.infolist()) or z.testzip():
            raise RuntimeError("ZIP integrity or STORE check failed")
    size=archive.stat().st_size
    print(json.dumps({"images":count,"archiveBytes":size,"compression":"STORE","sha256":digest(archive),"source":"six verified private grade archives"}))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:f.write(f"## Combined private image archive\n\n{count} verified PNG images; {size:,} bytes; ZIP STORE; indexed and verified in R2. No publisher downloads.\n")
