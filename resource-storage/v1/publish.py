#!/usr/bin/env python3
"""Optional private R2 publisher. pip install boto3. Never commits or logs credentials."""
import argparse
import json
import os
from pathlib import Path
from pack import digest, ID
def publish(root, collection, bucket):
    import boto3
    from botocore.exceptions import ClientError
    if not ID.fullmatch(collection):
        raise ValueError("Invalid collection")
    base = Path(root) / collection
    pointer = json.loads((base/"latest.json").read_text())
    version = pointer["version"]
    if len(version)!=64 or any(c not in "0123456789abcdef" for c in version):
        raise ValueError("Invalid version")
    path = base/version
    archive, indexfile = path/"archive.zip", path/"index.json"
    idx = json.loads(indexfile.read_text())
    if (pointer != {"schema":1,"collection":collection,"version":version}
        or idx["collection"]!=collection or idx["version"]!=version
        or idx["archiveSize"]!=archive.stat().st_size or digest(archive)!=version):
        raise ValueError("Archive/index/pointer mismatch")
    s3 = boto3.client("s3", endpoint_url=os.environ["R2_ENDPOINT"], region_name="auto")
    prefix = "resource-storage/"+collection+"/"
    def immutable(file, key, content_type, expected_hash):
        def existing():
            try:
                return s3.head_object(Bucket=bucket, Key=key)
            except ClientError as e:
                if e.response["Error"]["Code"] in ("404","NotFound","NoSuchKey"):
                    return None
                raise
        obj = existing()
        if obj is None:
            # Single publisher per collection; never replace an existing version.
            s3.upload_file(str(file), bucket, key, ExtraArgs={
                "ContentType":content_type,"Metadata":{"sha256":expected_hash}})
            obj = existing()
        if not obj or obj["ContentLength"]!=file.stat().st_size or obj.get("Metadata",{}).get("sha256")!=expected_hash:
            raise ValueError("Existing immutable object differs: "+key)
    immutable(archive,prefix+version+"/archive.zip","application/zip",version)
    immutable(indexfile,prefix+version+"/index.json","application/json",digest(indexfile))
    # Commit the version only after both immutable objects are verified.
    s3.put_object(Bucket=bucket,Key=prefix+"latest.json",Body=json.dumps(pointer).encode(),
                  ContentType="application/json",CacheControl="no-store")
    print("Published "+collection+" "+version)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("root");p.add_argument("collection");p.add_argument("bucket")
    a=p.parse_args();publish(a.root,a.collection,a.bucket)
