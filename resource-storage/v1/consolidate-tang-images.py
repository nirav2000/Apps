"""Consolidate existing exact captured previews into one indexed ZIP_STORED.
Never fetch a new publisher resource. Preserve all grade archives and verify
the original uploaded capture's grade fingerprints before publishing.
"""
import base64, hashlib, importlib.util, json, os, re, tempfile, zipfile
from pathlib import Path
from pack import digest, check_path, pack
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
    # The separate archive is already captured in private Biz and transferred
    # by the fixed hash-pinned import endpoint. No requests to the publisher.
    captured_sha="a436dd006a2c3bddbce002bdee7d530b2bd454b8bea50286ccad69e6144d5bad"
    manifest_sha="7f0e0c8daa9f5a36197844f52a54ae145ea75c4f"
    capture=root/"additional.zip";source_manifest=root/"additional.json"
    R2.download(R2.DST,"tang-media/staged/"+captured_sha+".zip",capture,4*1024*1024)
    R2.download(R2.DST,"tang-media/staged/"+manifest_sha+".json",source_manifest,1024*1024)
    raw=source_manifest.read_bytes()
    if digest(capture)!=captured_sha or capture.stat().st_size!=2831970:
        raise RuntimeError("Additional image archive fingerprint mismatch")
    if hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\x00"+raw).hexdigest()!=manifest_sha:
        raise RuntimeError("Source manifest fingerprint mismatch")
    source=json.loads(raw)
    if source.get("archiveSHA256")!=captured_sha or source.get("summary")!={"saved":420}:
        raise RuntimeError("Unexpected source manifest")
    records={};aliases={}
    for item in source["items"]:
        name=check_path(item["file"]);ident=item["sourceId"];sha=item["sha256"]
        if item["state"]!="saved" or not re.fullmatch(r"[a-f0-9]{64}",ident) or not re.fullmatch(r"[a-f0-9]{64}",sha) or not re.fullmatch(r"(thumbnail|legacy)/[a-f0-9]{64}\.(png|jpg|webp|gif|avif)",name):
            raise RuntimeError("Unexpected image manifest record")
        if ident in aliases or Path(name).stem!=sha:
            raise RuntimeError("Duplicate source reference or invalid image hash")
        aliases[ident]=name
        if name in records and records[name]!=(sha,item["bytes"]):
            raise RuntimeError("Conflicting image fingerprints")
        records[name]=(sha,item["bytes"])
    if len(records)!=419 or len(aliases)!=420:
        raise RuntimeError("Unexpected additional image coverage")
    with zipfile.ZipFile(capture) as z:
        members=z.infolist()
        if len(members)!=419 or set(i.filename for i in members)!=set(records) or any(i.compress_type!=zipfile.ZIP_STORED or i.flag_bits&1 for i in members) or z.testzip():
            raise RuntimeError("Invalid additional image ZIP")
        for i in members:
            sha,size=records[i.filename]
            if i.file_size!=size or not 0<size<=5*1024*1024:
                raise RuntimeError("Unexpected image size")
            b=z.read(i)
            if hashlib.sha256(b).hexdigest()!=sha:
                raise RuntimeError("Additional image content mismatch")
            p=folder/i.filename;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
    # The in-ZIP manifest supports direct lesson/asset lookup and source URL
    # lookup by SHA-256 of the exact UTF-8 URL. No signed URL strings are stored.
    # The shared packer also creates the separate immutable byte-offset index.
    images={}
    for p in sorted(folder.rglob("*")):
        if not p.is_file():continue
        name=p.relative_to(folder).as_posix()
        kind="lesson-preview" if "/" not in name else ("generator" if name.startswith("generator-assets/") else name.split("/")[0])
        images[name]={"sha256":digest(p),"bytes":p.stat().st_size,"category":kind}
    if len(images)!=1249:raise RuntimeError("Unexpected image count")
    lessons={p[:-4]:p for p in images if re.fullmatch(r"g[0-5]l\d{3}\.png",p)}
    generator_names={p.split("/",1)[1]:p for p in images if p.startswith("generator-assets/")}
    manifest={"schema":1,"collection":"tang-images-all","imageCount":1249,"referenceCount":1250,"lookup":{"lessons":lessons,"generatorAssets":generator_names,"sourceUrlSha256":aliases},"images":images}
    (folder/"manifest.json").write_text(json.dumps(manifest,separators=(",",":"),sort_keys=True),encoding="utf-8")
    out=root/"packed"
    # Validate every indexed byte range before publishing the latest pointer.
    target=pack(folder,out,"tang-images-all")
    archive=target/"archive.zip";idx=json.loads((target/"index.json").read_text())
    with zipfile.ZipFile(archive) as z,archive.open("rb") as f:
        if len(z.infolist())!=1250 or any(e.compress_type!=zipfile.ZIP_STORED for e in z.infolist()) or z.testzip():
            raise RuntimeError("ZIP integrity or STORE check failed")
        if json.loads(z.read("manifest.json"))!=manifest:raise RuntimeError("Manifest round trip failed")
        for name,e in idx["entries"].items():
            f.seek(e["offset"]);b=f.read(e["length"])
            if b!=z.read(name):raise RuntimeError("Byte offset lookup mismatch")
    count=R2.publish(folder,out,"tang-images-all")
    if count!=1250:raise RuntimeError("Published image/manifest count mismatch")
    size=archive.stat().st_size
    print(json.dumps({"images":1249,"manifestEntries":1250,"archiveBytes":size,"compression":"STORE","sha256":digest(archive),"source":"verified private captures only"}))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:f.write(f"## Combined private image archive\n\n1,249 verified images plus manifest.json; {size:,} bytes; ZIP STORE; all 1,250 byte-offset entries verified in R2. No publisher downloads.\n")
