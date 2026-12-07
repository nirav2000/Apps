#!/usr/bin/env python3
"""Build a standard ZIP_STORED archive and a byte-offset index. Python stdlib only."""
import argparse
import hashlib
import json
import pathlib
import re
import shutil
import struct
import tempfile
import zipfile

TYPES = {".pdf":"application/pdf", ".jpg":"image/jpeg", ".jpeg":"image/jpeg",
         ".png":"image/png", ".webp":"image/webp", ".gif":"image/gif", ".avif":"image/avif"}
ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
MAX_INDEX = 2 * 1024 * 1024
def check_path(name):
    if not name or len(name.encode("utf-8")) > 1024 or "\\" in name or any(
        not x or x in (".", "..") for x in name.split("/")
    ) or any(ord(c) < 32 or ord(c) == 127 for c in name):
        raise ValueError("Unsafe resource path: " + repr(name))
    return name

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def pack(source, output, collection):
    source, output = pathlib.Path(source).resolve(), pathlib.Path(output).resolve()
    if not ID.fullmatch(collection):
        raise ValueError("Invalid collection ID")
    if source.is_dir() and (output == source or source in output.parents):
        raise ValueError("Output must be outside the source directory")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        temp = pathlib.Path(tmp)
        archive = temp / "archive.zip"
        seen = set()
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as dest:
            def copy(name, stream):
                name = check_path(name)
                if name in seen:
                    raise ValueError("Duplicate resource: " + name)
                seen.add(name)
                info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_STORED
                with dest.open(info, "w", force_zip64=True) as dst:
                    shutil.copyfileobj(stream, dst, length=1024*1024)
            if source.is_dir():
                for p in sorted(source.rglob("*")):
                    if p.is_symlink():
                        raise ValueError("Symlinks are not supported: " + str(p))
                    if p.is_file():
                        with p.open("rb") as f:
                            copy(p.relative_to(source).as_posix(), f)
            elif zipfile.is_zipfile(source):
                with zipfile.ZipFile(source) as original:
                    for info in sorted(original.infolist(), key=lambda x:x.filename):
                        if info.is_dir():
                            continue
                        if info.flag_bits & 1:
                            raise ValueError("Encrypted input ZIP not supported")
                        if (info.external_attr >> 16) & 0o170000 == 0o120000:
                            raise ValueError("Symlink entries not supported")
                        with original.open(info) as f:
                            copy(info.filename, f)
            else:
                raise ValueError("Input must be a directory or ordinary ZIP")
        if not seen:
            raise ValueError("Empty collection")
        version = digest(archive)
        size = archive.stat().st_size
        entries = {}
        with zipfile.ZipFile(archive) as z, archive.open("rb") as f:
            for info in z.infolist():
                f.seek(info.header_offset)
                header = f.read(30)
                if header[:4] != b"PK\x03\x04" or info.compress_type != 0:
                    raise ValueError("Unexpected ZIP local header")
                n, extra = struct.unpack_from("<HH", header, 26)
                offset = info.header_offset + 30 + n + extra
                if offset + info.file_size > size:
                    raise ValueError("Invalid ZIP offset")
                entries[info.filename] = {"offset":offset, "length":info.file_size,
                    "type":TYPES.get(pathlib.PurePosixPath(info.filename).suffix.lower(),
                                     "application/octet-stream")}
        index = {"schema":1,"collection":collection,"version":version,
                 "archiveSize":size,"entries":entries}
        data = json.dumps(index, ensure_ascii=False, separators=(",",":")).encode()
        if len(data) > MAX_INDEX:
            raise ValueError("Index exceeds 2 MiB; split into smaller collections")
        target = output / collection / version
        target.mkdir(parents=True, exist_ok=True)
        if (target / "archive.zip").exists():
            if digest(target / "archive.zip") != version:
                raise ValueError("Existing immutable archive is corrupt")
        else:
            archive.replace(target / "archive.zip")
        (target / "index.json").write_bytes(data)
        pointer = output / collection / "latest.json"
        staged = pointer.with_suffix(".tmp")
        staged.write_text(json.dumps({"schema":1,"collection":collection,"version":version}))
        staged.replace(pointer)
        return target

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source")
    p.add_argument("output")
    p.add_argument("collection")
    a = p.parse_args()
    print(pack(a.source,a.output,a.collection))
