# Private Tang media preservation

Use the shared resource storage library, existing private bucket and credentials. The combined image collection is `tang-images-all`, built exclusively from verified private captures: 810 lesson previews, 20 generator PNGs, 416 distinct thumbnail references and four legacy image references (419 distinct additional files). The verified release contains 1,249 images and `manifest.json` (1,250 ZIP STORE entries; 21,604,675 bytes; SHA-256 `d151093b8962d40755620a87a2b671f1a52cf088bb7b7a86fc8981ddd7bfd734`). The manifest maps lesson codes, generator asset names and SHA-256 of exact original image URL strings to private archive paths; each image has its size, category and SHA-256. The separate immutable `index.json` supplies the ZIP byte offset, length and MIME type for every entry. Every byte-range lookup was checked against the ZIP member before publication. No original files are deleted. The existing indexed viewer can download the standard ZIP; Lessons prioritises it and Videos resolves archived thumbnails lazily without a remote fallback. The full verification run is https://github.com/nirav2000/Apps/actions/runs/48159729086.

For future video archival, use only file downloads expressly authorized by the rights holder. The manually dispatched background GitHub Actions job reads a fixed private R2 object tang-video-archive/v1/approved-queue.json. Schema: {"schema":1,"enabled":true,"items":[{"id":"unique-stable-id","downloadAuthorized":true,"downloadUrl":"authorized-direct-mp4-url"}]}. Never commit the queue, URL tokens, or media to GitHub. The job does not turn Vimeo playback links into download links. It saves at most three verified files per run, checks SHA-256 on R2 readback, and skips completed IDs. Files are stored privately, not exposed by the resource viewer until playback support is added. Requests that encounter access denial, redirection or throttling stop. The provider must allow retained copies. Code pushes run synthetic tests only; downloading requires a manual workflow dispatch.

Automatic downloading is disabled as of 8 December 2026. The workflow has no schedule and only an explicit manual dispatch can process the approved private queue. Pushes run synthetic tests only. The earlier run 48166403801 found no enabled approved queue and downloaded nothing. Keep the queue and archive software for future manual use. Do not re-enable automatically without the owner's explicit instruction. A playback URL is not a download approval. Video assets over 250 MiB and non-MP4 formats are reported for review; no format conversion or access-control bypass is attempted.

## Download to a Mac only

Save [archive-authorized-videos.py](https://raw.githubusercontent.com/nirav2000/Apps/main/resource-storage/v1/archive-authorized-videos.py) in Downloads. Local mode uses Python 3's standard library only. No credentials, R2 access or other repository files are required.

Make a private ~/Downloads/tang-queue.json using the queue format above with direct MP4 download links approved for retention. Keep signed links off GitHub. Preview without contacting any provider:

```sh
cd ~/Downloads
python3 archive-authorized-videos.py --local-queue tang-queue.json
```

Only when ready, add `--download` to that command. Default destination is ~/Movies/Tang Math. To choose an external disk use `--directory "/Volumes/MyDrive/Tang Math"`. Use an APFS or other hard-link capable filesystem. The default batch size is three. Set `--limit 25` for larger batches. Each file may be up to 8 GiB in local mode. Reruns verify local checksums, skip complete files and stop on a conflict. Interrupted individual transfers restart from the beginning. The separate GitHub workflow uses explicit --r2 mode and retains its existing limits.
