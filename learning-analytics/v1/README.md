# Shared Learning Analytics API v1

Owner-authenticated, read-only analytics of existing immutable learning evidence. First adapter: Next French. No other app data is accessed.

## Access and scope

- `GET /health` is public service health only; `POST /v1/session-comparison` requires the existing kk-syllabus Firebase user's short-lived ID token in the Authorization header. See openapi.json.
- The server verifies Google's RS256 signature, project, issuer, expiry and configured parent UID, and forwards only that caller token to read-only Firestore queries. Firestore rules remain authoritative. No administrator credential, token minting, credential storage, new identity or rules change.
- Allow only the three Next French evidence prefixes, explicit adult/sai learner, allowed tracks and bounded UTC windows (baseline 1–120 minutes, overall 31 days). Verify every nested document's scope. Query by document prefix with a bound of 4,000 documents per prefix; date selection is in memory. If the bound or permission check fails, return an error rather than a misleading partial report. Rate limit three requests per minute.
- Reports contain aggregate measurements, no raw answers, account IDs, session IDs, arbitrary audit text or individual document records. Do not persist or publish reports in GitHub, logs or public artifacts. Cache-Control: no-store. Production observability disabled for this Worker.

## Method

Compare the specified earlier time window with the first or latest exercise-bearing recorded session after the cutoff, and provide a whole-session report. Exclude crossing sessions; flag exercises lacking session IDs. Similarity uses the current French variation heuristic. Report counts, not elapsed active study time; distinguish independent marked translation from models, listening, dictation, and supported repair. Progress uses unique authored completion refs; protected checks, repairs and adaptive skips are separate. Progress records have no session ID, so their counts are track/time scoped. No inference of mastery from completion; historical oral self-report is unscored. Unsynced events and device cache versions are not inferred from deployment dates.

## User interface and API integration

In Next French, choose learner and course, Learning dashboard → Session journey → Compare learning sessions. The existing signed-in browser requests its own report. Dates are UTC; copy of an aggregate JSON report is explicit. No second sign-in is needed if the existing owner session is valid. An API definition is not a ChatGPT connection: a separate, approved user-authenticated integration is needed for direct chat access. Do not copy Firebase tokens into chat.

## Deployment and tests

Separate Worker, `wrangler-learning-analytics.jsonc`, using established Cloudflare deployment credentials. GitHub Actions runs synthetic tests before deployment and health/unauthorised checks afterwards. No App Monitor Worker, Firestore, credential or existing evidence changes. Actual owner-authenticated data acceptance requires the owner's existing signed-in browser. Other learning apps require separate reviewed adapters and tests.

### Authentication reliability (20261128b)
The browser refreshes its existing Firebase ID token once when the API returns 401. No separate account, forced sign-out or credential transfer. The verifier retries a rotated Google public signing key once without cache, and separates unavailable signing-key/configuration services (503) from rejected identity (401). All existing owner, project, signature and Firestore checks remain required. Deployment additionally verifies the Worker's ability to retrieve and import a public Google signing key using `/health?check=signing-keys`; this route is rate limited and reads no learner data. Synthetic tests do not substitute for real owner-session acceptance.

The signing-key loader uses Google's documented metadata/JWK endpoint directly and the documented legacy JWK path as a fallback. Both are fixed Google public URLs, with no bearer token and no redirects. Public health reports only a coarse failure stage (configuration, key fetch, HTTP, format or import), not sensitive values. All signature and owner checks are unchanged.

### Production root cause (20261128d)
Cloudflare workerd does not support `redirect: 'error'`; it throws before any upstream fetch. Both public key retrieval and authenticated Firestore reads now use `redirect: 'manual'` and explicitly reject 3xx responses, preserving the no-redirect security guarantee. Regression tests assert the Worker-compatible mode and that credentials are not forwarded to a redirect destination. Reference: https://developers.cloudflare.com/workers/runtime-apis/request/ . The production public-key readiness check catches runtime-specific failures missed by Node-only mocks.
