"""Consolidate existing exact captured previews into one indexed ZIP_STORED.
Never fetch a new publisher resource. Preserve all grade archives and verify
the original uploaded capture's grade fingerprints before publishing.
"""
import base64, importlib.util, json, os, re, tempfile, zipfile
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
    # Read existing reviewed generator from the same private R2 bucket.
    # Parse its embedded image map as data, not executable JavaScript.
    expected="6c9a0f1de311aca15effc0144c0e910aaea4055e1737967a203db168571424d9"
    generator=root/"generator.html"
    R2.download(R2.DST,"tang-generator/v311/"+expected+".html",generator,18*1024*1024)
    if generator.stat().st_size!=17004272 or digest(generator)!=expected:
        raise RuntimeError("Generator integrity mismatch")
    text=generator.read_text(encoding="utf-8")
    marker="window.TangData="
    if text.count(marker)!=1:raise RuntimeError("Generator data marker mismatch")
    data,_=json.JSONDecoder().raw_decode(text.split(marker,1)[1])
    assets=data.get("images",{})
    if len(assets)!=20:raise RuntimeError("Unexpected generator asset count")
    assetdir=folder/"generator-assets";assetdir.mkdir()
    for name,value in sorted(assets.items()):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+\.png",name) or not value.startswith("data:image/png;base64,"):
            raise RuntimeError("Unexpected generator image format")
        b=base64.b64decode(value.split(",",1)[1],validate=True)
        preview.validate_png(b)
        (assetdir/name).write_bytes(b)
    count=R2.publish(folder,root/"packed","tang-images-all")
    if count!=830:raise RuntimeError("Published image count mismatch")
    v=json.loads((root/"packed"/"tang-images-all"/"latest.json").read_text())["version"]
    archive=root/"packed"/"tang-images-all"/v/"archive.zip"
    with zipfile.ZipFile(archive) as z:
        if len(z.infolist())!=830 or any(e.compress_type!=zipfile.ZIP_STORED for e in z.infolist()) or z.testzip():
            raise RuntimeError("ZIP integrity or STORE check failed")
    size=archive.stat().st_size
    print(json.dumps({"images":count,"archiveBytes":size,"compression":"STORE","sha256":digest(archive),"source":"six verified private grade archives and verified v3.1.1 generator"}))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:f.write(f"## Combined private image archive\n\n{count} verified PNG images; {size:,} bytes; ZIP STORE; indexed and verified in R2. 810 lesson previews and 20 generator images. No publisher downloads.\n")
