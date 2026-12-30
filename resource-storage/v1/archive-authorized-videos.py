"""Resumable private archive of expressly authorized, provider-supplied MP4 files.

The legacy R2 workflow accepts approved direct MP4 files only. The explicit
local-only Vimeo mode can use the user's existing playlist player links for
recordings they have permission to retain offline. No access-control bypass,
cookies, proxies, or DRM workarounds; never log private URLs.
"""
import argparse, collections, concurrent.futures, datetime, hashlib, importlib.util, json, math, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
SCRIPT_VERSION="2026.12.30.6"
HERE=Path(__file__).resolve().parent
r2=None
BASE="tang-video-archive/v1/"
QUEUE=BASE+"approved-queue.json"
LIMIT=250*1024*1024
ID=re.compile(r"[a-z0-9][a-z0-9_-]{0,79}")
def allowed_url(value):
    try:
        u=urllib.parse.urlsplit(value)
        h=(u.hostname or "").lower()
        return u.scheme=="https" and not u.username and not u.password and u.port in (None,443) and not u.fragment and (
            h.endswith(".vimeocdn.com") or h in ("vimeocdn.com","download-video.akamaized.net","progressive-video.akamaized.net","cdn.tangmath.com")
        ) and u.path.lower().endswith(".mp4")
    except (ValueError,TypeError):return False
def read_json(key,temp,limit=2*1024*1024):
    try:
        r2.download(r2.DST,key,temp,limit)
        return json.loads(temp.read_text())
    except urllib.error.HTTPError as e:
        if e.code==404:return None
        raise
def write_json(key,path,value):
    path.write_text(json.dumps(value,separators=(",",":")))
    r2.put(path,key,"application/json")
def sha_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()
def get_file(url,path,limit=LIMIT):
    if not allowed_url(url):raise ValueError("Not an approved direct MP4 URL")
    req=urllib.request.Request(url,headers={"Accept":"video/mp4","User-Agent":"PrivateAuthorizedMediaArchive/1.0"})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=45) as response:
        if response.status!=200 or response.headers.get_content_type()!="video/mp4":
            raise ValueError("Provider did not return a downloadable MP4")
        length=response.headers.get("Content-Length")
        if not length or not length.isdigit() or not 12<=int(length)<=limit:
            raise ValueError("Unknown or unsupported video size")
        total=0
        with path.open("wb") as out:
            while chunk:=response.read(1024*1024):
                total+=len(chunk)
                if total>limit or total>int(length):raise ValueError("Video size mismatch")
                out.write(chunk)
        if total!=int(length):raise ValueError("Incomplete video")
    with path.open("rb") as f:
        if f.read(12)[4:8]!=b"ftyp":raise ValueError("Invalid MP4 container")
    return total,sha_file(path)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

# Local-only Vimeo workflow. The --authorized-vimeo flag is the user's explicit
# confirmation that they have permission to retain these recordings offline.
# Do not supply session cookies, impersonation, DRM workarounds or proxy options.
def vimeo_player(item):
    """Only a player link matching its stable Vimeo ID is accepted."""
    try:
        u=urllib.parse.urlsplit(item.get("playerUrl",""))
        m=re.fullmatch(r"/video/(\d{1,15})/?",u.path)
        if not m or item.get("id")!="vimeo-"+m[1] or u.scheme!="https" or u.netloc!="player.vimeo.com" or u.fragment:
            return None
        return u.geturl()
    except (ValueError,TypeError):return None

def media_duration(path):
    try:
        result=subprocess.run(["ffprobe","-v","error","-select_streams","v:0","-show_entries","stream=codec_type:format=duration","-of","json",str(path)],
            capture_output=True,text=True,timeout=60,check=True)
        meta=json.loads(result.stdout)
        if not any(s.get("codec_type")=="video" for s in meta.get("streams",[])):return None
        duration=float(meta["format"]["duration"])
        return duration if math.isfinite(duration) and duration>0 else None
    except (OSError,ValueError,KeyError,subprocess.SubprocessError):return None

def duration_matches(path,item):
    actual=media_duration(path)
    expected=item.get("durationSeconds")
    if actual is None or not isinstance(expected,(int,float)) or not math.isfinite(expected) or expected<=0:return False
    # Catalogue durations come from teaching recordings/captions, not byte-exact media manifests.
    return abs(actual-expected)<=max(20,expected*.08) and all(
        isinstance(clip,dict) and isinstance(clip.get("end"),(int,float)) and actual+8>=clip["end"]
        for clip in item.get("clips",[]))

def normalize_title(s):
    return " ".join(re.findall(r"\w+",str(s).casefold()))

def local_inventory(roots):
    result=[]
    seen=set()
    for root in roots:
        root=root.expanduser()
        if not root.is_dir() or root.is_symlink():continue
        for directory,dirs,files in os.walk(root,followlinks=False):
            dirs[:]=[d for d in dirs if not d.startswith(".") and not (Path(directory)/d).is_symlink()]
            for name in files:
                p=Path(directory)/name
                if p.suffix.lower() not in (".mp4",".m4v",".mov",".mkv",".webm") or p.is_symlink():continue
                if p not in seen:seen.add(p);result.append(p)
    return result

def find_existing(item,candidates):
    ident=item["id"]
    vimeo_id=ident.removeprefix("vimeo-")
    if not vimeo_id.isdigit():return None
    token=re.compile(r"(?<!\d)"+re.escape(vimeo_id)+r"(?!\d)")
    titles={normalize_title(item.get("title",""))}
    # An exact title can match old copies with no ID, provided the full duration agrees.
    titles.discard("")
    for p in candidates:
        if token.search(p.stem) or normalize_title(p.stem) in titles:
            if duration_matches(p,item):return p
    return None

class VimeoDownloadError(Exception):
    def __init__(self,reason,stop=False):
        super().__init__(reason)
        self.stop=stop

def safe_error(detail):
    # Never print player URLs or signed query strings returned by the provider.
    lines=[line.strip() for line in detail.splitlines() if "error:" in line.lower()]
    line=lines[-1] if lines else "yt-dlp exited with an error; try a one-video format check"
    line=re.sub(r"https?://\S+", "[URL removed]",line,flags=re.I)
    line=re.sub(r"(?i)\b(?:token|signature|sig|h|key|auth|access_token|expires)=[^\s&]+","[parameter removed]",line)
    return line[:350]

def _number(value):
    try:
        n=float(value)
        return n if math.isfinite(n) and n>=0 else None
    except (ValueError,TypeError):return None

def progress_line(line):
    """Parse only our numeric progress template, never raw extractor output."""
    if "TANG_PROGRESS|" not in line:return None
    values=line.split("TANG_PROGRESS|",1)[1].strip().split("|")
    if len(values)!=6:return None
    downloaded,total,speed,eta,fragment,count=map(_number,values)
    parts=[]
    if downloaded is not None:
        parts.append(f"{downloaded/1024**2:.1f} MiB"+(f" / {total/1024**2:.1f} MiB ({min(100,100*downloaded/total):.1f}%)" if total else ""))
    if speed is not None:parts.append(f"{speed/1024**2:.2f} MiB/s")
    if eta is not None:parts.append(f"ETA {int(eta)//60}:{int(eta)%60:02d}")
    if fragment is not None and count:parts.append(f"fragment {int(fragment)}/{int(count)}")
    return " | ".join(parts) if parts else "Working…"

class LiveConsole:
    """One updating terminal row per worker. Non-TTY output remains readable."""
    def __init__(self,stream=None):
        self.out=stream or sys.stdout;self.tty=self.out.isatty()
        self.lock=threading.RLock();self.rows={};self.summary="";self.drawn=0;self.last=0;self.last_log={}
    def _clear(self):
        if not self.tty:return
        for _ in range(self.drawn):self.out.write("\x1b[1A\r\x1b[2K")
        self.drawn=0
    def _draw(self):
        if not self.tty:return
        width=max(20,shutil.get_terminal_size((100,24)).columns-1)
        lines=[(key+" "+value)[:width] for key,value in sorted(self.rows.items(),key=lambda pair:int(pair[0][1:].split("/")[0]))]
        if self.summary:lines.append(self.summary[:width])
        for line in lines:self.out.write(line+"\n")
        self.drawn=len(lines);self.out.flush();self.last=time.monotonic()
    def update(self,key,value):
        with self.lock:
            self.rows[key]=value;now=time.monotonic()
            if self.tty:
                if now-self.last>=.25 or not self.drawn:self._clear();self._draw()
            elif now-self.last_log.get(key,0)>=5:
                print(key+" "+value,file=self.out,flush=True);self.last_log[key]=now
    def log(self,*parts):
        with self.lock:
            self._clear();print(*parts,file=self.out,flush=True);self._draw()
    def done(self,key,*parts):
        with self.lock:
            self._clear();self.rows.pop(key,None);self.last_log.pop(key,None)
            print(key,*parts,file=self.out,flush=True);self._draw()
    def total(self,value):
        with self.lock:
            self.summary=value
            if self.tty:self._clear();self._draw()
            else:print(value,file=self.out,flush=True)
    def close(self):
        with self.lock:self._clear();self.rows.clear();self.summary="";self.out.flush()

class DownloadSession:
    def __init__(self):
        self.stop=threading.Event();self.lock=threading.Lock();self.processes=set()
    def register(self,proc):
        with self.lock:
            self.processes.add(proc)
            if self.stop.is_set() and proc.poll() is None:
                try:proc.terminate()
                except OSError:pass
    def unregister(self,proc):
        with self.lock:self.processes.discard(proc)
    def cancel(self):
        self.stop.set()
        with self.lock:
            for proc in list(self.processes):
                try:
                    if proc.poll() is None:proc.terminate()
                except OSError:pass

def discover_activity_repo(explicit=None):
    """Locate an existing authorized checkout without requiring another app."""
    candidates=[explicit.expanduser()] if explicit else [Path.cwd(),Path.home()/"Biz",Path.home()/"FrenchStories",Path.home()/"Projects"/"Biz"]
    for root in candidates:
        if not root.is_dir():continue
        try:
            result=subprocess.run(["git","-C",str(root),"remote","get-url","--push","origin"],capture_output=True,text=True,check=True,timeout=5)
            if re.fullmatch(r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)nirav2000/Biz(?:\.git)?",result.stdout.strip()):
                return root
        except (OSError,subprocess.SubprocessError):pass
    return None


def run_yt_dlp(command,input,prefix="",progress_hook=None,console=None,session=None):
    """Stream safe progress and retain only a bounded diagnostic tail."""
    tail=collections.deque(maxlen=40)
    emit=lambda text:console.update(prefix,text) if console else print(prefix+" "+text,flush=True)
    with subprocess.Popen(command,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                          text=True,encoding="utf-8",errors="replace",bufsize=1) as proc:
        if session:session.register(proc)
        try:
            try:proc.stdin.write(input)
            except BrokenPipeError:pass
            finally:
                try:proc.stdin.close()
                except BrokenPipeError:pass
            post=False;stream=1;previous=None;base=0
            for line in proc.stdout:
                progress=progress_line(line)
                if progress is not None:
                    values=list(map(_number,line.split("TANG_PROGRESS|",1)[1].strip().split("|")))
                    downloaded,total,speed,eta,fragment,count=values
                    if previous and previous[0] is not None and downloaded is not None and downloaded<previous[0]*.7 and previous[1] and previous[0]>=previous[1]*.95:
                        base+=previous[0];stream+=1
                    previous=(downloaded,total)
                    emit(f"Stream {stream} · "+progress)
                    if progress_hook:progress_hook(stream,downloaded,total,speed,eta,base+(downloaded or 0))
                elif "TANG_POSTPROCESS|" in line:
                    if not post:
                        emit("Combining / remuxing streams…");post=True
                elif "TANG_FORMAT|" in line:
                    # Resolution and container are the only printed format metadata.
                    fields=line.split("TANG_FORMAT|",1)[1].strip().split("|")
                    if len(fields)==2 and re.fullmatch(r"(?:\d+x\d+|\d+p|NA|unknown)",fields[0]) and re.fullmatch(r"[a-zA-Z0-9]{1,12}",fields[1]):
                        emit("Selected "+fields[0]+" ("+fields[1]+")")
                else:tail.append(line.rstrip()[:8000])
            return subprocess.CompletedProcess(command,proc.wait(),stdout="",stderr="\n".join(tail))
        except KeyboardInterrupt:
            proc.terminate()
            try:proc.wait(timeout=5)
            except subprocess.TimeoutExpired:proc.kill();proc.wait()
            print("\nInterrupted. Partial files are retained for your next run.",flush=True)
            raise
        finally:
            if session:session.unregister(proc)

def overall(counts,total,saved_bytes,console=None):
    done=counts["existing"]+counts["downloaded"]
    processed=sum(counts.values())
    line=(f"Overall: {done}/{total} ready locally ({100*done/max(1,total):.1f}%) | "
          f"{processed}/{total} checked | {counts['downloaded']} new, {counts['existing']} existing, "
          f"{counts['unavailable']} failed, {counts['needs_authorization']} need authorization | "
          f"{saved_bytes/1024**3:.2f} GiB newly saved")
    if console:console.total(line)
    else:print(line,flush=True)

def get_vimeo(item,folder,height,fragments=4,prefix="",progress_hook=None,console=None,session=None):
    url=vimeo_player(item)
    if not url:raise VimeoDownloadError("invalid Vimeo player reference",True)
    if folder.is_symlink():raise VimeoDownloadError("refusing symlink",True)
    folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    if any(p.is_symlink() for p in folder.iterdir()):raise VimeoDownloadError("refusing symlink in partial download",True)
    target=folder/"media.mp4"
    # Stable output path allows the downloader to resume partial files on the next run.
    if target.is_file() and duration_matches(target,item):return target
    if target.exists():raise VimeoDownloadError("existing partial MP4 needs review",True)
    command=["yt-dlp","--ignore-config","--no-playlist","--no-overwrites","--continue",
              "--progress","--newline","--progress-delta","1","--quiet","--no-warnings","--color","never",
              "--progress-template","download:TANG_PROGRESS|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress.fragment_index)s|%(progress.fragment_count)s",
              "--progress-template","postprocess:TANG_POSTPROCESS|%(progress.status)s",
              "--print","before_dl:TANG_FORMAT|%(resolution)s|%(ext)s","--no-simulate",
              "--concurrent-fragments",str(fragments),"--abort-on-unavailable-fragments","--socket-timeout","30",
              "--retries","0","--fragment-retries","0","--max-filesize","8G",
              "--format","bv*+ba/b",
              "--format-sort",f"res:{height},ext:mp4:m4a",
              "--merge-output-format","mp4","--remux-video","mp4","--output",str(folder/"media.%(ext)s"),"--batch-file","-"]
    # The input URL (including any private hash) never appears in logs or command-line arguments.
    result=run_yt_dlp(command,input=url+"\n",prefix=prefix,progress_hook=progress_hook,console=console,session=session)
    if result.returncode:
        detail=result.stderr+" "+result.stdout
        lower=detail.lower()
        if any(t in lower for t in ("http error 429","too many requests","rate limit","http error 401","http error 403","sign in","log in","login required","password","private video","not authorized","not authorised","permission","forbidden","drm","geo-restricted","not available in your country","download disabled")):
            raise VimeoDownloadError("access restriction or rate limit reported; no bypass attempted",True)
        if "no module named expat" in lower or "no module named 'pyexpat'" in lower or "simplexmltreebuilder" in lower:
            raise VimeoDownloadError("local yt-dlp Python XML parser (Expat) is missing or broken. Repair yt-dlp or use its official standalone macOS build before retrying.",True)
        if "no module named" in lower or "ffmpeg not found" in lower or "ffprobe not found" in lower or "no such option" in lower or "unrecognized arguments" in lower:
            raise VimeoDownloadError("local yt-dlp dependency or option error: "+safe_error(detail),True)
        if "requested format is not available" in lower or "no video formats found" in lower:
            raise VimeoDownloadError("no compatible video/audio format: "+safe_error(detail))
        raise VimeoDownloadError("video download failed: "+safe_error(detail))

    if not target.is_file() or not duration_matches(target,item):
        raise VimeoDownloadError("download did not produce a complete matching video",True)
    return target

class ActivityObserver:
    """Counts-only telemetry, reusing the owner's existing private status publisher."""
    def __init__(self,items,root,existing_dirs,repo,interval=30,publisher=None):
        self.items=items;self.root=root;self.repo=repo;self.interval=interval
        self.lock=threading.Lock();self.end=threading.Event();self.thread=None
        self.transfer={};self.external={};self.rate=0;self.last_total=None
        self.last_sample=None;self.started=time.monotonic();self.last_change=self.started
        self.initial=None;self.last_published=None;self.final_state=None
        if publisher is None:
            if discover_activity_repo(repo) is None:raise ValueError("Existing private dashboard checkout not found")
            path=repo/"ideas"/"french-stories"/"skool"/"status.py"
            if not path.is_file():raise ValueError("Existing shared activity publisher is missing; update the private repository")
            spec=importlib.util.spec_from_file_location("shared_activity_status",path)
            module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
            publisher=module.publish
        self.logger=lambda *parts:print(*parts,flush=True)
        self.publisher=publisher
        candidates=local_inventory([root,*existing_dirs])
        for item in items:
            if (root/(item["id"]+".mp4")).is_file() and (root/(item["id"]+".json")).is_file():continue
            p=find_existing(item,candidates)
            if p:self.external[item["id"]]=p
    def mark_existing(self,item,path):
        with self.lock:self.external[item["id"]]=path
    def stream(self,position,stream,downloaded,total,speed,eta,combined):
        with self.lock:
            self.transfer[position]=dict(position=position,stream=stream,downloaded=downloaded,total=total,
                               speed=speed,eta=eta,combined=combined,at=time.monotonic())
    def snapshot(self,state="running",now=None):
        now=time.monotonic() if now is None else now
        with self.lock:
            external=dict(self.external);transfer=dict(self.transfer)
        verified={};partial_bytes=0;partial_by_position={}
        for pos,item in enumerate(self.items,1):
            key=item["id"];p=self.root/(key+".mp4");index=self.root/(key+".json")
            try:
                if p.is_file() and index.is_file() and not p.is_symlink() and not index.is_symlink():
                    record=json.loads(index.read_text())
                    if record.get("id")==key and re.fullmatch(r"[0-9a-f]{64}",str(record.get("sha256",""))) and record.get("bytes")==p.stat().st_size:
                        verified[key]=p.stat().st_size
                elif key in external and external[key].is_file():
                    verified[key]=external[key].stat().st_size
            except (OSError,ValueError,AttributeError):pass
            if key in verified:continue
            folder=self.root/".tang-partials"/key
            try:
                files=[p for p in folder.iterdir() if p.is_file() and not p.is_symlink() and
                       re.fullmatch(r"media(?:\.f[^/]+)?\.(?:mp4|m4a|webm|mkv|mov)(?:\.part)?",p.name)]
                # Fragments and .ytdl metadata are excluded. During remux, avoid counting final and source tracks twice.
                merged=sum(p.stat().st_size for p in files if p.name=="media.mp4")
                components=sum(p.stat().st_size for p in files if p.name!="media.mp4")
                n=max(merged,components)
                if n>0:partial_bytes+=n;partial_by_position[pos]=n
            except OSError:pass
        done=len(verified);total=len(self.items);saved=sum(verified.values())
        if self.initial is None:self.initial=set(verified)
        received=saved+partial_bytes
        if self.last_sample is not None and now>self.last_sample:
            change=received-self.last_total
            instant=max(0,change/(now-self.last_sample))
            self.rate=instant if not self.rate else .6*instant+.4*self.rate
            if change!=0 or done!=getattr(self,"last_done",None):self.last_change=now
        self.last_sample=now;self.last_total=received;self.last_done=done
        source_seconds=lambda xs:sum(max(0,float(item.get("durationSeconds") or 0)) for item in self.items if item["id"] in xs)
        new_duration=source_seconds(set(verified)-self.initial)
        remaining_duration=source_seconds({item["id"] for item in self.items if item["id"] not in verified})
        elapsed=max(1,now-self.started)
        eta=None
        if new_duration>0:
            eta=math.ceil(remaining_duration*elapsed/new_duration)
        elif self.rate>0 and saved>0 and source_seconds(set(verified))>0:
            eta=math.ceil(remaining_duration*saved/source_seconds(set(verified))/self.rate)
        transfers={}
        fresh={pos:v for pos,v in transfer.items() if 0<=now-v.get("at",0)<20 and 1<=pos<=total and self.items[pos-1]["id"] not in verified}
        # For a watcher, show active partials. For live workers, retain only fresh streams.
        for pos,n in partial_by_position.items():
            transfers[pos]={"position":pos,"receiving_bytes":n}
        for pos,v in fresh.items():
            row=transfers.setdefault(pos,{"position":pos,"receiving_bytes":0})
            row["receiving_bytes"]=max(row["receiving_bytes"],int(v.get("combined") or 0))
            row["stream"]=v["stream"]
            if v.get("speed") is not None:row["bytes_per_second"]=round(v["speed"])
            if v.get("eta") is not None:row["eta_seconds"]=round(v["eta"])
            if v.get("downloaded") is not None and v.get("total"):row["percent"]=round(min(100,100*v["downloaded"]/v["total"]),1)
        partial_bytes=sum(v["receiving_bytes"] for v in transfers.values())
        rate=sum(v.get("bytes_per_second",0) for v in transfers.values()) if any("bytes_per_second" in v for v in transfers.values()) else self.rate
        if done==total:state="complete";eta=0
        if state!="running":rate=0;transfers={};eta=0 if state=="complete" else None
        job=dict(title="Tang Math guided playlist",unit="recordings",state=state,done=done,total=total,
                 remaining=total-done,estimated=False,eta_seconds=eta,eta_estimated=eta is not None and eta>0,
                 bytes=saved,downloading=len(transfers),
                 receiving_bytes=partial_bytes if state=="running" else 0,bytes_per_second=max(0,round(rate or 0)),
                 updated_at=datetime.datetime.now(datetime.timezone.utc).isoformat())
        if transfers:
            job["transfers"]=[transfers[x] for x in sorted(transfers)][:8]
            first=job["transfers"][0];job["current_position"]=first["position"]
            for old,new in (("stream","current_stream"),("percent","current_percent"),("eta_seconds","current_eta_seconds")):
                if old in first:job[new]=first[old]
        return job
    def publish(self,job):
        try:
            self.publisher({"tang-math-playlist":job},self.repo)
            self.logger("Activity Dashboard updated —",job["done"],"/",job["total"],"recordings")
        except Exception:
            self.logger("Activity Dashboard sync pending — check private Git write access; downloads unaffected.")
    def loop(self,watch=False):
        while True:
            job=self.snapshot(self.final_state or "running");now=time.monotonic()
            finished=job["state"]=="complete"
            idle=watch and now-self.last_change>=180
            if idle and not finished:job=self.snapshot("stopped")
            if self.last_published is None or now-self.last_published>=self.interval or finished or self.end.is_set() or idle:
                self.publish(job);self.last_published=time.monotonic()
            if finished or idle or self.end.is_set():return
            self.end.wait(5)
    def start(self):
        self.thread=threading.Thread(target=self.loop,daemon=True);self.thread.start()
    def finish(self,state):
        self.final_state=state;self.end.set()
        if self.thread:self.thread.join(timeout=30)
    def watch(self):
        print("Watching the local playlist. No media downloads or uploads from this process.",flush=True)
        try:self.loop(watch=True)
        except KeyboardInterrupt:
            self.publish(self.snapshot("stopped"))

def local_only(args):
    """Explicit local mode. Never initialise R2 or persist signed URLs."""
    path=args.local_queue.expanduser()
    data=json.loads(path.read_text())
    items=data.get("items")
    if data.get("schema")!=1 or not isinstance(items,list) or len(items)>2000:
        raise ValueError("Invalid local queue")
    ids=set()
    for item in items:
        ident=item.get("id") if isinstance(item,dict) else None
        if not isinstance(ident,str) or not ID.fullmatch(ident) or ident in ids:
            raise ValueError("Invalid or duplicate media ID")
        ids.add(ident)
    root=args.directory.expanduser()
    if not args.download and not args.watch_activity:
        print("Preview only. No media network requests or file writes.")
    elif data.get("enabled") is not True and not args.authorized_vimeo:
        raise SystemExit("Local queue is disabled.")
    if args.authorized_vimeo and not shutil.which("ffprobe"):
        raise SystemExit("Install ffmpeg first (brew install ffmpeg).")
    if args.download and args.authorized_vimeo and not shutil.which("yt-dlp"):
        raise SystemExit("Install yt-dlp first (brew install yt-dlp).")
    if args.download:root.mkdir(mode=0o700,parents=True,exist_ok=True)
    if root.is_symlink():raise SystemExit("Refusing symlink destination.")
    candidates=local_inventory([root,*args.existing_dir]) if args.authorized_vimeo else []
    print(f"Tang playlist downloader {SCRIPT_VERSION} | {args.workers} video workers × {args.fragments} fragments | preferred {args.max_height}p",flush=True)
    print("Local destination:",root,flush=True)
    console=LiveConsole()
    observer=None
    if not args.no_dashboard and (args.download or args.watch_activity):
        repo=discover_activity_repo(args.activity_repo)
        if repo:
            try:
                observer=ActivityObserver(items,root,args.existing_dir,repo,args.activity_interval)
                observer.logger=console.log
                console.log("Activity Dashboard: connected to existing private checkout")
            except Exception:console.log("Activity Dashboard unavailable; downloads unaffected.")
        else:console.log("Activity Dashboard: no authorized private checkout found; downloads unaffected.")
    if args.watch_activity:
        if not observer:raise SystemExit("No private dashboard checkout found; use --activity-repo to select it.")
        return observer.watch()
    if observer and args.download:observer.start()
    try:
        return local_batch(args,items,root,candidates,observer,console)
    finally:
        console.close()
        if observer and args.download:observer.finish("stopped")

def download_one(args,item,position,total,root,observer,console,session,direct):
    key=item["id"];prefix=f"[{position}/{total}] {key}"
    target=root/(key+".mp4");index=root/(key+".json")
    if session.stop.is_set():return ("cancelled",0,"")
    console.update(prefix,"Connecting…")
    try:
        with tempfile.TemporaryDirectory(dir=root,prefix=".tang-") as tmp:
            tmp=Path(tmp)
            if direct:
                part=tmp/"media.part"
                size,digest=get_file(item["downloadUrl"],part,limit=8*1024**3)
            else:
                partials=root/".tang-partials"
                if partials.is_symlink():raise VimeoDownloadError("refusing symlink partial directory",True)
                hook=(lambda *values:observer.stream(position,*values)) if observer else None
                part=get_vimeo(item,partials/key,args.max_height,args.fragments,prefix,hook,console,session)
                size=part.stat().st_size
                if size>8*1024**3:raise VimeoDownloadError("local video exceeds size limit",True)
                console.update(prefix,"Verifying local file…")
                digest=sha_file(part)
            if session.stop.is_set():return ("cancelled",0,"")
            record=tmp/"status.json"
            record.write_text(json.dumps(dict(id=key,bytes=size,sha256=digest,title=item.get("title",""))))
            os.link(part,target)
            os.link(record,index)
            if not direct:
                part.unlink()
                try:part.parent.rmdir()
                except OSError:pass
            return ("saved",size,"")
    except VimeoDownloadError as exc:
        if session.stop.is_set():return ("cancelled",0,"")
        if exc.stop:session.cancel()
        return ("failed",0,str(exc))
    except Exception as exc:
        if session.stop.is_set():return ("cancelled",0,"")
        session.cancel()
        return ("failed",0,"stopped: "+type(exc).__name__)

def local_batch(args,items,root,candidates,observer,console):
    counts={"existing":0,"ready":0,"downloaded":0,"unavailable":0,"needs_authorization":0}
    saved_bytes=0;pending=[]
    for position,item in enumerate(items,1):
        key=item["id"];prefix=f"[{position}/{len(items)}] {key}"
        target=root/(key+".mp4");index=root/(key+".json")
        if target.is_symlink() or index.is_symlink():raise SystemExit(key+": refusing symlink")
        if target.exists() and index.exists():
            try:verified=target.is_file() and index.is_file() and json.loads(index.read_text()).get("sha256")==sha_file(target)
            except (OSError,ValueError,AttributeError):verified=False
            if verified:
                console.log(prefix,"verified, skipping");counts["existing"]+=1;continue
            raise SystemExit(key+": existing file conflict, nothing overwritten")
        if args.authorized_vimeo:
            existing=find_existing(item,candidates)
            if existing:
                if observer:observer.mark_existing(item,existing)
                console.log(prefix,"existing matching full recording, skipping",existing.name);counts["existing"]+=1;continue
        if target.exists() or index.exists():raise SystemExit(key+": existing file conflict, nothing overwritten")
        direct=item.get("downloadAuthorized") is True and allowed_url(item.get("downloadUrl"))
        player=args.authorized_vimeo and vimeo_player(item)
        if not direct and not player:
            console.log(prefix,"skipped: needs authorised direct MP4 or valid player link");counts["needs_authorization"]+=1;continue
        if len(pending)>=args.limit:continue
        pending.append((position,item,direct))
        if not args.download:
            console.log(prefix,"ready ("+("direct MP4" if direct else "Vimeo")+")");counts["ready"]+=1
    overall(counts,len(items),saved_bytes,console)
    if args.download and pending:
        session=DownloadSession();pool=concurrent.futures.ThreadPoolExecutor(max_workers=args.workers)
        waiting=iter(pending);active={}
        def fill():
            while len(active)<args.workers and not session.stop.is_set():
                try:position,item,direct=next(waiting)
                except StopIteration:break
                f=pool.submit(download_one,args,item,position,len(items),root,observer,console,session,direct)
                active[f]=(position,item["id"])
        try:
            fill()
            while active:
                done,_=concurrent.futures.wait(active,return_when=concurrent.futures.FIRST_COMPLETED)
                for f in done:
                    position,key=active.pop(f);prefix=f"[{position}/{len(items)}] {key}"
                    status,size,error=f.result()
                    if status=="saved":
                        counts["downloaded"]+=1;saved_bytes+=size;console.done(prefix,"saved",size,"bytes")
                    elif status=="failed":
                        counts["unavailable"]+=1;console.done(prefix,error)
                    else:console.done(prefix,"paused; partial retained")
                    overall(counts,len(items),saved_bytes,console)
                fill()
        except KeyboardInterrupt:
            session.cancel();console.log("Interrupted. Partial files retained; re-run to resume.");raise SystemExit(130)
        finally:
            pool.shutdown(wait=True,cancel_futures=True)
    counts["not_processed"]=len(items)-sum(counts.values())
    console.close();print("Summary:",json.dumps(counts))
    if args.download and (counts["unavailable"] or counts["needs_authorization"]):raise SystemExit(1)


def main():
    global r2
    parser=argparse.ArgumentParser()
    parser.add_argument("--version",action="version",version=SCRIPT_VERSION)
    parser.add_argument("--activity-repo",type=Path,help="Optional override for auto-detected private dashboard checkout")
    parser.add_argument("--no-dashboard",action="store_true",help="Disable dashboard telemetry")
    parser.add_argument("--workers",type=int,choices=range(1,5),default=3,help="Simultaneous video downloads (default 3, max 4)")
    parser.add_argument("--activity-interval",type=int,choices=range(15,121),default=30,help="Dashboard publication interval, seconds")
    parser.add_argument("--watch-activity",action="store_true",help="Monitor an already-running local download without downloading media")
    parser.add_argument("--fragments",type=int,choices=range(1,9),default=4,help="Parallel HLS/DASH fragments (default 4, max 8)")
    parser.add_argument("--limit",type=int,default=3)
    parser.add_argument("--local-queue",type=Path,help="Local JSON queue, never contacts Cloudflare")
    parser.add_argument("--directory",type=Path,default=Path.home()/"Movies"/"Tang Math")
    parser.add_argument("--download",action="store_true",help="Start approved local downloads (default is preview)")
    parser.add_argument("--authorized-vimeo",action="store_true",help="Confirm permission to retain the playlist's Vimeo recordings; local mode only")
    parser.add_argument("--existing-dir",type=Path,action="append",default=[],help="Additional local video directory to check recursively (repeatable)")
    parser.add_argument("--max-height",type=int,choices=[360,480,720,1080],default=720,help="Preferred Vimeo resolution ceiling (default 720p; smallest available if no lower format exists)")
    parser.add_argument("--r2",action="store_true",help="Explicit legacy cloud workflow only")
    args=parser.parse_args()
    if args.local_queue:
        if args.r2 or not 1<=args.limit<=2000:parser.error("Use local mode alone and a limit of 1–2000")
        if args.watch_activity and (args.download or args.no_dashboard):parser.error("Watching requires dashboard enabled and no --download")
        if args.workers*args.fragments>24:parser.error("Use at most 24 total parallel fragments")
        return local_only(args)
    if args.authorized_vimeo or args.existing_dir or args.activity_repo or args.watch_activity or args.download or not args.r2:parser.error("Choose --local-queue FILE for a local preview")
    spec=importlib.util.spec_from_file_location("private_r2",HERE/"migrate-tang-r2.py")
    r2=importlib.util.module_from_spec(spec);spec.loader.exec_module(r2)
    if not 1<=args.limit<=5:raise ValueError("Batch limit must be 1-5")
    with tempfile.TemporaryDirectory(prefix="private-video-archive-") as t:
        root=Path(t);tmp=root/"record.json"
        queue=read_json(QUEUE,tmp)
        if queue is None or queue.get("enabled") is not True:
            print("No enabled private approved download queue. No media requests made.");return
        items=queue.get("items")
        if queue.get("schema")!=1 or not isinstance(items,list) or len(items)>2000:
            raise ValueError("Invalid private approval queue")
        ids=set()
        for item in items:
            if not isinstance(item,dict) or not ID.fullmatch(str(item.get("id",""))) or item["id"] in ids:
                raise ValueError("Invalid or duplicate media ID")
            ids.add(item["id"])
        counts={"completed":0,"already_archived":0,"skipped_unapproved":0,"failed":0}
        for item in items:
            if counts["completed"]+counts["failed"]>=args.limit:break
            if item.get("downloadAuthorized") is not True or not allowed_url(item.get("downloadUrl")):
                counts["skipped_unapproved"]+=1;continue
            ident=item["id"];status_key=BASE+"status/"+ident+".json"
            old=read_json(status_key,tmp)
            if old and old.get("state")=="complete":
                counts["already_archived"]+=1;continue
            mp4=root/"media.mp4";check=root/"verify.mp4"
            try:
                size,digest=get_file(item["downloadUrl"],mp4)
                key=BASE+"files/"+ident+"/"+digest+".mp4"
                r2.put(mp4,key,"video/mp4")
                r2.download(r2.DST,key,check,LIMIT)
                if check.stat().st_size!=size or sha_file(check)!=digest:
                    raise ValueError("Private archive verification failed")
                write_json(status_key,tmp,{"schema":1,"id":ident,"state":"complete","object":key,"bytes":size,"sha256":digest,"completedAt":int(time.time())})
                counts["completed"]+=1
            except urllib.error.HTTPError as e:
                counts["failed"]+=1
                write_json(status_key,tmp,{"schema":1,"id":ident,"state":"retry_required","httpStatus":e.code,"checkedAt":int(time.time())})
                # Do not continue on access denial, redirect or throttling.
                if e.code in (301,302,303,307,308,401,403,429):break
            except (ValueError,OSError,RuntimeError):
                counts["failed"]+=1
                write_json(status_key,tmp,{"schema":1,"id":ident,"state":"retry_required","checkedAt":int(time.time())})
            finally:
                mp4.unlink(missing_ok=True);check.unlink(missing_ok=True)
            time.sleep(1)
        print(json.dumps(counts))
        if counts["failed"]:raise SystemExit(1)
if __name__=="__main__":main()
