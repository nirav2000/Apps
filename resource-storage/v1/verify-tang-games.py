"""Read-only acceptance check for the prepared private Tang Math game archive.
No publisher assets, index contents, credentials, or fetched files are logged or retained.
Uses the existing scoped resource-storage migration reader. Never writes to R2.
"""
import hashlib, importlib.util, json, re, struct, tempfile, urllib.error, zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("r2_reader", Path(__file__).with_name("migrate-tang-r2.py"))
r2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r2)
COLLECTION = "rd-tang-math-games"
EXPECTED = "13fdbb4cae373b8351ab0be2cf3fd426c69bbeaaa173d215627d06f7b1f34c79"
SIZE = 152228438

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def main():
    prefix = "resource-storage/" + COLLECTION + "/"
    with tempfile.TemporaryDirectory(prefix="private-game-verify-") as tmp:
        root = Path(tmp)
        try:
            r2.download(r2.DST, prefix + "latest.json", root / "latest.json", 4096)
            latest = json.loads((root / "latest.json").read_text())
            require(latest.get("schema") == 1 and latest.get("collection") == COLLECTION, "Invalid collection pointer")
            require(latest.get("version") == EXPECTED, "Published version differs from prepared full collection")
            r2.download(r2.DST, prefix + EXPECTED + "/index.json", root / "index.json", 2 * 1024 * 1024)
            index = json.loads((root / "index.json").read_text())
            require(index.get("schema") == 1 and index.get("collection") == COLLECTION and index.get("version") == EXPECTED and index.get("archiveSize") == SIZE, "Private index metadata mismatch")
            require(len(index["entries"]) == 876, "Unexpected indexed member count")
            archive = root / "archive.zip"
            r2.download(r2.DST, prefix + EXPECTED + "/archive.zip", archive, SIZE)
        except urllib.error.HTTPError as e:
            raise RuntimeError("Private R2 read failed: HTTP " + str(e.code)) from None
        require(archive.stat().st_size == SIZE, "Archive length mismatch")
        with archive.open("rb") as f:
            require(hashlib.file_digest(f, "sha256").hexdigest() == EXPECTED, "Archive checksum mismatch")
        with zipfile.ZipFile(archive) as z, archive.open("rb") as f:
            names = z.namelist()
            require(len(names) == 876 and len(set(names)) == len(names) and set(names) == set(index["entries"]), "ZIP/index membership mismatch")
            require(z.testzip() is None, "ZIP CRC check failed")
            for item in z.infolist():
                e = index["entries"][item.filename]
                f.seek(item.header_offset)
                header = f.read(30)
                require(header[:4] == b"PK\x03\x04" and item.compress_type == zipfile.ZIP_STORED, "Expected STORE member")
                n, x = struct.unpack_from("<HH", header, 26)
                offset = item.header_offset + 30 + n + x
                require(e["offset"] == offset and e["length"] == item.file_size and e["type"] == "application/octet-stream" and offset + item.file_size <= SIZE, "Byte offset mismatch")
                f.seek(offset)
                data = f.read(item.file_size)
                require(data == z.read(item), "Indexed bytes differ from ZIP member")
                if item.filename.startswith("games/"):
                    require(item.filename == "games/" + hashlib.sha256(data).hexdigest() + ".html", "Game digest mismatch")
                elif item.filename.startswith("assets/"):
                    require(item.filename == "assets/" + hashlib.sha256(data).hexdigest(), "Asset digest mismatch")
            m = json.loads(z.read("game-catalogue.json"))
            require(m["schema"] == "tang-local-games-v2", "Wrong game manifest format")
            records = m["records"]
            ids = {str(r["taskId"]) for r in records}
            require(len(records) == len(ids) == 740 and "19349" not in ids, "Task coverage mismatch")
            require(sum(n.startswith("games/") for n in names) == 740 and sum(n.startswith("assets/") for n in names) == 135, "Unexpected archive composition")
            for r in records:
                require(r["verification"] == "offline-launch" and r["path"] == "games/" + r["sha256"] + ".html" and index["entries"][r["path"]]["length"] == r["bytes"], "Unverified game mapping")
                for a in r["assets"]:
                    require(a["path"] == "assets/" + a["sha256"] and index["entries"][a["path"]]["length"] == a["bytes"], "Asset mapping mismatch")
        r2.download(r2.DST, prefix + "latest.json", root / "latest-after.json", 4096)
        require(json.loads((root / "latest-after.json").read_text()) == latest, "Version changed during verification")
    print("PASS: live private pointer and exact prepared archive verified; 740 game mappings, 135 shared assets, 876 indexed files, 152228438 bytes. All CRC, SHA-256 and range checks passed.")

if __name__ == "__main__":
    main()
