# Shared private app registration

For new private apps, use the App Monitor registry. Do not write a separate authentication flow, place private content in GitHub Pages, or use the administrator token in an app. The existing two-word device approval flow is shared.

## Register once

Open [App Monitor → Private app registry](https://nirav2000.github.io/Apps/app-monitor.html#appRegistration), sign in with a passkey, and enter an app ID, name, URL, allowed files and approval lifetime. A public app shell is not an authorisation boundary; all private data must be served by a backend enforcing the exact scope.

API base: `https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor`.

- `GET /apps`: list managed and legacy scopes (administrator passkey).
- `POST /apps/register`: create a new registration (administrator passkey).
- `PATCH /apps/{appId}`: update using the current `revision` field; changes revoke all previous grants. Set `enabled:false` to disable. PATCH with only revision revokes all devices without changing settings.
- Existing `/device/request`, `/device/poll`, `/device/session`, `/device/list`, `/device/revoke` continue to work.

Example registration body (send JSON with the current administrator session in `X-App-Monitor-Session`, Origin `https://nirav2000.github.io`; never place tokens in URLs or commit them):

```json
{"appId":"example-private","name":"Example","url":"https://nirav2000.github.io/Apps/example.html","source":"github","resources":["data.json"],"approvalDuration":"until-revoked","enabled":true}
```

The server assigns a revision. App IDs are lowercase letters, digits, hyphens (3–64 chars); legacy names are reserved. Resource names must be simple filenames with allowed extensions. GitHub source reads only regular files in private `nirav2000/Biz/ideas/{appId}/private-data/` on main using the existing server credential; R2 source reads only `_private-apps/v1/{appId}/` in APP_MONITOR_DATA (upload using existing owner storage tools, not the public app). Upstream locations and credentials cannot be specified by clients. No arbitrary proxying, private writes, directory listings or redirects. Protect the source repository and avoid symlinks. Custom APIs requiring writes or specialised validation still need dedicated scoped routes.

## Integrate

```html
<script src="https://nirav2000.github.io/Apps/device-client.js"></script>
<script>
const auth = AppDevice.client("example-private");
// Run from a user action; existing trusted devices do not need another approval.
async function loadPrivateData() {
  await auth.requireApproval();
  const response = await auth.readResource("data.json");
  return response.json();
}
</script>
```

Approval requires matching two words in App Monitor. Until-revoked grants require passkey administrator confirmation and survive admin logout; the grant is checked on each private read and can be revoked individually in Login approvals or collectively in Private app registry. Clearing browser storage requires a new approval. Legacy apps remain session-limited by design; Maths Coding Worksheets is seeded as a registered app, keeping its original validated route and existing short-lived approvals. Existing approvals cannot access the new generic route unless re-approved. Local browser credentials are bearer tokens scoped on the server, not hardware-bound keys; same-origin code is trusted and must not include untrusted scripts. Revocation cannot recall already downloaded files.

Before publishing, confirm that unauthenticated requests and wrong-scope requests are denied, registration does not grant access by itself, and revocation works. Preserve the staged deployment and rollback gates.
