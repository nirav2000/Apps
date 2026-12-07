# OFS private archive
Dedicated R2 bucket; existing App Monitor passkey verified server-side on every request. Original file checked for exact SHA-256 and byte length. Successful upload requires full private read-back verification. No data in source or CI logs; no public R2 access; no new client-side encryption. No modification to App Monitor or CBDFB. Upload only with authority to store these records. Same-origin Pages apps share a trust boundary; browser code and passkey account must remain trusted. Never expose archive through GitHub Pages. Actual owner upload is a separate step.

## Assessment archive
`/assessments` is an independently fingerprinted, owner-passkey-only GET/PUT route for the deduplicated CAT/PTM/PTE/PASS file. The existing `/snapshot` object and App Monitor Worker remain unchanged. Upload only the original verified assessment bundle. No pupil data in this repository.

## v3
Corrected full SHA-256 and additional approved reference-inclusive bundle. GET prefers reference-inclusive archive if present. No pupil data or reference scores in source. Report object and App Monitor unchanged.

## v4
Adds a newer approved private snapshot containing separately identified current cohort notes; GET prefers the new snapshot, with older versions retained as fallback. Only an exact allowlisted file is accepted. No pupil names, scores or notes in source or CI. Existing report archive and App Monitor unchanged.

## v6
New verified snapshot with original reference school report data (separate from SAS and PASS), with older approved archives retained. No report text, pupil scores, or PDF files in source. Authentication and report archive unchanged.

## v7
Adds the exact fingerprint of the corrected reference assessment snapshot, with all CAT batteries and assessment period verified against the supplied original PDF. The existing reports, previous archives, and authentication remain unchanged. No pupil score values or PDF contents in source.

## v8
Accept corrected reference snapshot distinguishing assessment period from results-issued period. Retain earlier immutable snapshots and prefer corrected snapshot if present. No personal data or source PDF contents committed.

## v9: scoped service-to-service import
Reuses the CBDFB GitHub OIDC pattern, binding audience to the OFS endpoint and the private Biz import-ofs-assessment.yml workflow. Authorizes only PUT of the exact pinned corrected archive, never GET, arbitrary object names, or the report snapshot. Signature, issuer, audience, expiration, repository and owner IDs, private visibility, branch, workflow and runner claims are verified before write; full private read-back verifies size and SHA-256. Browser access still requires the existing App Monitor passkey. Owner-approved input staged as an unreferenced blob in private Biz. No records, tokens or request bodies in public source or CI logs.
