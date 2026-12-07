# CBDFB private archive service

Independent Worker with a dedicated private R2 bucket, fixed hash-pinned snapshot, and existing App Monitor administrator passkey verification through a service binding. No archive bytes, visitor records, credentials, or private data are committed here. Only the exact original archive can be stored via a verified owner session. No App Monitor or Firebase modifications. CI verifies denial; live owner upload/read must be checked separately.

## Automated original archive import

A separate write-only PUT /import/github accepts GitHub Actions OIDC credentials only for the exact private nirav2000/Biz main-branch import workflow, using immutable repository and owner IDs, private visibility, expected workflow ref, issuer, RS256 signature, audience, expiration, event and hosted-runner checks. It accepts only the pinned original file and verifies the stored object by full SHA-256 read-back. It does not accept browser calls, list data, or return archive contents. The passkey-only /snapshot route is unchanged. No long-lived cross-repository token is needed. Import job is defined in the private Biz repository; existing App Monitor Worker and Firebase remain untouched.
