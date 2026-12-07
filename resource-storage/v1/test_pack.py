import json, pathlib, tempfile, unittest, zipfile
from pack import pack
class PackTests(unittest.TestCase):
    def test_zip_offsets_and_update(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t); src=root/"source";src.mkdir()
            files={"nested/a.pdf":b"%PDF-1.7\nfake","b.png":b"\x89PNG\r\n\x1a\nexample","empty.bin":b""}
            for p,data in files.items():
                f=src/p;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(data)
            a=pack(src,root/"out","sample")
            i=json.loads((a/"index.json").read_text()); archive=(a/"archive.zip").read_bytes()
            with zipfile.ZipFile(a/"archive.zip") as z:
                self.assertIsNone(z.testzip())
                for p,data in files.items():
                    e=i["entries"][p];self.assertEqual(archive[e["offset"]:e["offset"]+e["length"]],data)
                    self.assertEqual(z.read(p),data)
                    self.assertEqual(z.getinfo(p).compress_type,zipfile.ZIP_STORED)
            self.assertEqual(pack(src,root/"out","sample"),a)
            (src/"b.png").write_bytes(b"new")
            b=pack(src,root/"out","sample");self.assertNotEqual(a,b);self.assertTrue(a.exists())
            self.assertEqual(json.loads((root/"out/sample/latest.json").read_text())["version"],b.name)
    def test_compressed_input_and_invalid_path(self):
        with tempfile.TemporaryDirectory() as t:
            r=pathlib.Path(t);z=r/"input.zip"
            with zipfile.ZipFile(z,"w",zipfile.ZIP_DEFLATED) as f:f.writestr("test.pdf",b"data"*200)
            dest=pack(z,r/"out","sample")
            with zipfile.ZipFile(dest/"archive.zip") as f:self.assertEqual(f.read("test.pdf"),b"data"*200)
            with zipfile.ZipFile(z,"w") as f:f.writestr("../escape",b"bad")
            with self.assertRaises(ValueError):pack(z,r/"out","sample")
if __name__=="__main__":unittest.main()
