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

class VimeoLocalTests(unittest.TestCase):
    def item(self,ident="1234"):
        return {"id":"vimeo-"+ident,"title":"Lesson example","playerUrl":"https://player.vimeo.com/video/"+ident+"?h=secret","durationSeconds":100,"clips":[{"end":90}],"downloadAuthorized":False}
    def test_player_validation(self):
        item=self.item()
        self.assertTrue(media.vimeo_player(item))
        for url in ["https://vimeo.com/1234","https://player.vimeo.com/video/1235","https://player.vimeo.com.attacker.invalid/video/1234","https://user@player.vimeo.com/video/1234"]:
            self.assertIsNone(media.vimeo_player(dict(item,playerUrl=url)))
    def test_inventory_matches_id_or_title_and_full_duration(self):
        with tempfile.TemporaryDirectory() as t,patch.object(media,"media_duration",return_value=100):
            root=Path(t);p=root/"previous title [1234].mp4";p.touch()
            self.assertEqual(media.find_existing(self.item(),media.local_inventory([root])),p)
            p.rename(root/"Lesson example.mov")
            self.assertEqual(media.find_existing(self.item(),media.local_inventory([root])),root/"Lesson example.mov")
            with patch.object(media,"media_duration",return_value=30):
                self.assertIsNone(media.find_existing(self.item(),media.local_inventory([root])))
    def test_preview_no_network_then_download_and_skip(self):
        import json
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as t,patch.object(media,"read_json",side_effect=AssertionError),patch.object(media,"write_json",side_effect=AssertionError),patch.object(media.time,"sleep"),patch.object(media.shutil,"which",return_value="/bin/tool"),patch.object(media,"duration_matches",return_value=True):
            root=Path(t);queue=root/"q.json";dest=root/"movies"
            queue.write_text(json.dumps({"schema":1,"enabled":False,"items":[self.item(),self.item("1235")]}))
            argv=["archive","--local-queue",str(queue),"--directory",str(dest),"--authorized-vimeo","--limit","51"]
            def run(cmd,**kwargs):
                self.assertEqual(cmd[0],"yt-dlp")
                self.assertEqual(cmd[cmd.index("--format")+1],"bv*+ba/b")
                self.assertEqual(cmd[cmd.index("--format-sort")+1],"res:720,ext:mp4:m4a")
                self.assertEqual(cmd[cmd.index("--remux-video")+1],"mp4")
                self.assertEqual(cmd[cmd.index("--concurrent-fragments")+1],"4")
                self.assertIn("--abort-on-unavailable-fragments",cmd)
                self.assertIn("--progress-template",cmd)
                self.assertNotIn("secret"," ".join(cmd))
                self.assertIn("?h=secret",kwargs["input"])
                self.assertNotIn("--cookies",cmd)
                output=Path(cmd[cmd.index("--output")+1].replace("%(ext)s","mp4"))
                output.write_bytes(b"test file")
                return SimpleNamespace(returncode=0,stderr="",stdout="")
            with patch.object(media,"run_yt_dlp",side_effect=run) as process,patch("sys.argv",argv):
                media.main();process.assert_not_called();self.assertFalse(dest.exists())
                with patch("sys.argv",argv+["--download"]):
                    media.main();media.main()
                self.assertEqual(process.call_count,2)
                self.assertNotIn("secret",(dest/"vimeo-1234.json").read_text())
                self.assertTrue((dest/"vimeo-1235.mp4").is_file())
    def test_missing_expat_stops_and_reports_local_dependency(self):
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as t,patch.object(media,"run_yt_dlp",return_value=SimpleNamespace(returncode=1,stderr="ERROR: No module named expat; use SimpleXMLTreeBuilder instead",stdout="")):
            with self.assertRaises(media.VimeoDownloadError) as exc:
                media.get_vimeo(self.item(),Path(t)/"partial",720)
            self.assertTrue(exc.exception.stop)
            self.assertIn("Expat",str(exc.exception))
    def test_progress_and_process_output_are_safe(self):
        import io,sys
        from contextlib import redirect_stdout
        self.assertEqual(media.progress_line("TANG_PROGRESS|1048576|2097152|1048576|3|4|8"), "1.0 MiB / 2.0 MiB (50.0%) | 1.00 MiB/s | ETA 0:03 | fragment 4/8")
        self.assertIsNone(media.progress_line("ERROR: https://example.com/?secret=123"))
        log=io.StringIO()
        cmd=[sys.executable,"-c","import sys;sys.stdin.read();print('TANG_PROGRESS|1048576|2097152|1048576|3|4|8');print('https://example.com/?secret=123');print('TANG_POSTPROCESS|started')"]
        with redirect_stdout(log):result=media.run_yt_dlp(cmd,input="private URL",prefix="[1/51]")
        self.assertEqual(result.returncode,0)
        self.assertIn("[1/51] Stream 1 · 1.0 MiB",log.getvalue())
        self.assertIn("Combining / remuxing",log.getvalue())
        self.assertNotIn("secret",log.getvalue())
    def test_activity_watcher_counts_files_speed_and_eta(self):
        import json
        from unittest.mock import Mock
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);publish=Mock()
            items=[self.item(),self.item("1235")]
            observer=media.ActivityObserver(items,root,[],root,publisher=publish)
            start=observer.started
            self.assertEqual(observer.snapshot(now=start)["done"],0)
            f=root/"vimeo-1234.mp4";f.write_bytes(b"video"*100)
            (root/"vimeo-1234.json").write_text(json.dumps({"id":"vimeo-1234","bytes":f.stat().st_size,"sha256":"a"*64}))
            partial=root/".tang-partials"/"vimeo-1235";partial.mkdir(parents=True)
            (partial/"media.f001.mp4.part").write_bytes(b"x"*100)
            job=observer.snapshot(now=start+10)
            self.assertEqual(job["done"],1);self.assertEqual(job["total"],2)
            self.assertEqual(job["receiving_bytes"],100);self.assertEqual(job["current_position"],2)
            self.assertGreater(job["bytes_per_second"],0);self.assertGreater(job["eta_seconds"],0)
            observer.stream(2,2,100,200,400,2,300)
            job=observer.snapshot()
            self.assertEqual(job["current_stream"],2);self.assertEqual(job["current_percent"],50)
            observer.publish(job)
            payload=publish.call_args.args[0]
            self.assertEqual(payload["tang-math-playlist"]["total"],2)
            self.assertNotIn("playerUrl",json.dumps(payload))
            self.assertNotIn("secret",json.dumps(payload))
            self.assertNotIn(str(root),json.dumps(payload))
            f2=root/"vimeo-1235.mp4";f2.write_bytes(b"second")
            (root/"vimeo-1235.json").write_text(json.dumps({"id":"vimeo-1235","bytes":f2.stat().st_size,"sha256":"b"*64}))
            final=observer.snapshot("stopped",start+20)
            self.assertEqual(final["state"],"complete");self.assertEqual(final["done"],2)
            self.assertEqual(final["eta_seconds"],0)
    def test_multiple_downloads_overlap(self):
        import json,threading
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as t,patch.object(media.shutil,"which",return_value="/bin/tool"),patch.object(media,"duration_matches",return_value=True):
            root=Path(t);q=root/"q.json";dest=root/"movies";barrier=threading.Barrier(2,timeout=3)
            q.write_text(json.dumps({"schema":1,"enabled":False,"items":[self.item(),self.item("1235")]}))
            def run(cmd,**kwargs):
                barrier.wait()
                output=Path(cmd[cmd.index("--output")+1].replace("%(ext)s","mp4"))
                output.write_bytes(b"test file")
                return SimpleNamespace(returncode=0,stderr="",stdout="")
            with patch.object(media,"run_yt_dlp",side_effect=run),patch("sys.argv",["archive","--local-queue",str(q),"--directory",str(dest),"--authorized-vimeo","--limit","51","--workers","2","--no-dashboard","--download"]):
                media.main()
            self.assertTrue((dest/"vimeo-1234.mp4").is_file());self.assertTrue((dest/"vimeo-1235.mp4").is_file())
    def test_live_console_rewrites_in_place(self):
        import io
        class TTY(io.StringIO):
            def isatty(self):return True
        out=TTY();console=media.LiveConsole(out)
        console.update("[1/51] vimeo-1234","10%")
        console.total("Overall: 0/51")
        console.update("[2/51] vimeo-1235","20%")
        console.total("Overall: 0/51")
        console.done("[1/51] vimeo-1234","saved")
        console.close()
        self.assertIn("\x1b[1A",out.getvalue())
        self.assertIn("[2/51]",out.getvalue())
        self.assertIn("saved",out.getvalue())
    def test_errors_never_print_private_player_urls(self):
        error=media.safe_error("ERROR: Request to https://player.vimeo.com/video/1?h=private failed")
        self.assertNotIn("private",error)
        self.assertIn("URL removed",error)
    def test_access_denied_stops_and_does_not_publish(self):
        import json
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as t,patch.object(media.shutil,"which",return_value="/bin/tool"),patch.object(media,"run_yt_dlp",return_value=SimpleNamespace(returncode=1,stderr="HTTP Error 403: Forbidden",stdout="")) as process:
            root=Path(t);q=root/"q.json";dest=root/"movies"
            q.write_text(json.dumps({"schema":1,"enabled":False,"items":[self.item(),self.item("1235")]}))
            with patch("sys.argv",["archive","--local-queue",str(q),"--directory",str(dest),"--authorized-vimeo","--limit","51","--workers","1","--download"]):
                with self.assertRaises(SystemExit):media.main()
            self.assertEqual(process.call_count,1)
            self.assertFalse((dest/"vimeo-1234.mp4").exists())

if __name__=="__main__":unittest.main()

