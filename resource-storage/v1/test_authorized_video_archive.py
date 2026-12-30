import importlib.util, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from email.message import Message
SPEC=importlib.util.spec_from_file_location("media",Path(__file__).with_name("archive-authorized-videos.py"))
media=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(media)

class Response:
    def __init__(self,body,ctype="video/mp4"):
        self.body=body;self.status=200;self.headers=Message()
        self.headers["Content-Type"]=ctype;self.headers["Content-Length"]=str(len(body))
    def read(self,n):
        chunk=self.body[:n];self.body=self.body[n:];return chunk
    def __enter__(self):return self
    def __exit__(self,*args):return False

class ArchiveTests(unittest.TestCase):
    def test_only_explicit_file_urls(self):
        self.assertTrue(media.allowed_url("https://video.example.vimeocdn.com/file.mp4?token=example"))
        for bad in (None,"https://player.vimeo.com/video/123?h=abc","https://tangmath.com/vaplayer/01_003",
                    "https://vimeo.com/123","https://cdn.tangmath.com/movie.m3u8","http://cdn.tangmath.com/movie.mp4",
                    "https://vimeocdn.com.attacker.invalid/movie.mp4","https://user@cdn.tangmath.com/movie.mp4",
                    "https://cdn.tangmath.com:999/movie.mp4"):
            self.assertFalse(media.allowed_url(bad),bad)
    def test_verifies_direct_mp4(self):
        body=b"\x00\x00\x00\x18ftypmp42"+b"synthetic-data"
        with tempfile.TemporaryDirectory() as t,patch.object(media.urllib.request,"build_opener") as opener:
            opener.return_value.open.return_value=Response(body)
            p=Path(t)/"test.mp4"
            n,h=media.get_file("https://cdn.tangmath.com/example.mp4",p)
            self.assertEqual(n,len(body));self.assertEqual(h,media.sha_file(p))
    def test_non_mp4_not_archived(self):
        with tempfile.TemporaryDirectory() as t,patch.object(media.urllib.request,"build_opener") as opener:
            opener.return_value.open.return_value=Response(b"not a file","text/html")
            with self.assertRaises(ValueError):media.get_file("https://cdn.tangmath.com/example.mp4",Path(t)/"test.mp4")
    def test_no_queue_means_no_requests(self):
        with patch.object(media,"read_json",return_value=None),patch.object(media,"get_file") as fetch,patch("sys.argv",["archive","--r2"]):
            media.main();fetch.assert_not_called()
    def test_unapproved_and_complete_are_skipped(self):
        queue={"schema":1,"enabled":True,"items":[
            {"id":"unapproved","downloadAuthorized":False,"downloadUrl":"https://cdn.tangmath.com/test.mp4"},
            {"id":"complete","downloadAuthorized":True,"downloadUrl":"https://cdn.tangmath.com/test.mp4"}]}
        with patch.object(media,"read_json",side_effect=[queue,{"state":"complete"}]),patch.object(media,"get_file") as fetch,patch("sys.argv",["archive","--r2"]):
            media.main();fetch.assert_not_called()
    def test_local_only_preview_download_and_resume(self):
        import json
        with tempfile.TemporaryDirectory() as t,patch.object(media,"read_json",side_effect=AssertionError),patch.object(media,"write_json",side_effect=AssertionError),patch.object(media.time,"sleep"),patch.object(media.urllib.request,"build_opener") as op:
            root=Path(t)
            queue=root/"q.json"
            dest=root/"movies"
            queue.write_text(json.dumps({"schema":1,"enabled":True,"items":[{"id":"one","downloadAuthorized":True,"downloadUrl":"https://cdn.tangmath.com/one.mp4?secret=test"}]}))
            argv=["archive","--local-queue",str(queue),"--directory",str(dest)]
            with patch("sys.argv",argv):media.main()
            op.assert_not_called()
            self.assertFalse(dest.exists())
            body=b"0000ftypmp42synthetic"
            op.return_value.open.return_value=Response(body)
            with patch("sys.argv",argv+["--download"]):
                media.main()
                media.main()
            self.assertEqual(op.return_value.open.call_count,1)
            self.assertEqual((dest/"one.mp4").read_bytes(),body)
            self.assertNotIn("secret",(dest/"one.json").read_text())
if __name__=="__main__":unittest.main()
