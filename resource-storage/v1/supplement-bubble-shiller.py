"""Add the official Shiller workbook without discarding verified BoE data.
Reads and verifies existing private archive; original and new normalized data stay in R2.
"""
import hashlib, importlib.util, json, pathlib, tempfile, re
def module(name,file):
    spec=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def main():
    p=module("publisher","migrate-tang-r2.py")
    a=module("acquirer","acquire-bubble-history.py")
    a.SHILLER="https://img1.wsimg.com/blobby/go/e5e77e0b-59d1-44d9-ab25-4763ac982e53/downloads/249997aa-1eef-4237-93ec-2d319f7881ab/ie_data.xls?ver=1794837439406"
    collection="bubble-lab-history";prefix="resource-storage/"+collection+"/"
    with tempfile.TemporaryDirectory(prefix="bubble-shiller-") as t:
        root=pathlib.Path(t);src=root/"data";src.mkdir()
        pointer=root/"latest.json";p.download(p.DST,prefix+"latest.json",pointer,4096)
        latest=json.loads(pointer.read_text());v=latest["version"]
        if latest.get("collection")!=collection or not re.fullmatch(r"[a-f0-9]{64}",v):raise ValueError("Invalid archive pointer")
        archive=root/"old.zip";p.download(p.DST,prefix+v+"/archive.zip",archive,100*1024*1024)
        if p.digest(archive)!=v:raise ValueError("Archive integrity failure")
        p.unpack(archive,src)
        register=json.loads((src/"coverage.json").read_text())
        if any(x["source"]=="Shiller" and x["status"]=="normalized" for x in register["sources"]):
            print("Existing verified Shiller snapshot preserved");return
        status=a.shiller(src)
        normalized=json.loads((src/"shiller.json").read_text())
        normalized["sourceUrl"]="https://shillerdata.com/"
        normalized["quality"]+=" Latest month may be provisional."
        a.dump(src/"shiller.json",normalized)
        register["sources"]=[x for x in register["sources"] if x["source"].lower()!="shiller"]+[status]
        register["retrieved"]=a.now()
        a.dump(src/"coverage.json",register)
        print(json.dumps(status),flush=True)
        p.publish(src,root/"packed",collection)
if __name__=="__main__":main()
