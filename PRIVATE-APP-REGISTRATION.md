# Private apps: mandatory shared registration pathway

**For every new private app, in any ChatGPT or Codex chat:** read this guide before creating files. Use the existing App Monitor registration API and two-word device approval client. Do not invent authentication or change the Worker for ordinary app registration.

## 1. Plan private source and public shell

- Default to private `nirav2000/Biz/ideas/<appId>/`, including private data under `private-data/`.
- Publish only reviewed public UI assets to GitHub Pages using the existing private-to-public workflow. Private content, passwords, access tokens and service credentials must never enter public Pages.
- App IDs are lowercase letters, digits and hyphens (3–64 characters, starting with a letter). Choose a stable, unique ID; never reuse another app's scope.
- App Monitor device approval is for owner-approved devices; it does not replace Firebase identities, per-user roles or existing data rules.

## 2. Register once (no Worker redeployment)

[Open Private app registry](https://nirav2000.github.io/Apps/app-monitor.html#appRegistration). Sign in using the owner passkey. Set app ID, display name, URL, resource source, exact allowed filenames, and approval duration (default **until revoked**).

API base: `https://apps-monitor-api.nirav2000-github.workers.dev/app-monitor`.

| Method and path | Purpose |
|---|---|
| `GET /apps` | List all registered apps and scopes |
| `GET /apps/{appId}` | Read one registration and its revision |
| `POST /apps/register` | Register a new app |
| `PATCH /apps/{appId}` | Modify existing registration (send current revision) |

All four routes need a valid administrator passkey session in `X-App-Monitor-Session` and origin `https://nirav2000.github.io`. No credential in a URL, source file, or public log. The server assigns the registration revision. PATCH revokes previous grants; set `enabled:false` to disable delegated access, or PATCH with just the current revision to revoke every approved device for that scope. Admin access itself remains separately protected.

Example body:

```json
{"appId":"example-private","name":"Example","url":"https://nirav2000.github.io/Example/","source":"github","resources":["data.json"],"approvalDuration":"until-revoked","enabled":true}
```

**When the chat cannot use a current passkey administrator session:** assemble the registration body and generate a draft link, instead of adding hardcoded Worker branches or asking the user to type all fields. The owner opens the link, signs in, reviews the prefilled form, and clicks Register app.

```js
const draft = {
  appId: "example-private", name: "Example",
  url: "https://nirav2000.github.io/Example/",
  source: "github", resources: ["data.json"],
  approvalDuration: "until-revoked", enabled: true
};
const registrationLink =
  "https://nirav2000.github.io/Apps/app-monitor.html#appRegistration?draft=" +
  encodeURIComponent(JSON.stringify(draft));
```

Draft URLs contain only non-secret metadata. Opening them does not register or approve anything. Check actual registration via the authenticated API or owner confirmation; until then report registration pending. No app can grant itself access.

### Private resource layout

GitHub source reads only explicitly listed regular files in private `nirav2000/Biz/ideas/<appId>/private-data/` on main using the existing server credential. R2 source reads only `_private-apps/v1/<appId>/` in APP_MONITOR_DATA (upload through owner storage tools). No arbitrary URLs, directory traversal, redirects or dynamic private writes. Simple filenames with allowed extensions: json, pdf, txt, csv, png, jpg, jpeg, webp, zip. Avoid symlinks. Apps with custom backends keep the original exact scoped API; registered dedicated permissions cannot be changed into a generic file gateway.

## 3. Integrate the shared client

```html
<script src="https://nirav2000.github.io/Apps/device-client.js"></script>
<script>
const auth = AppDevice.client("example-private");
// Run on an explicit user action; already approved devices are recognised.
async function loadPrivateData() {
  await auth.requireApproval();
  const response = await auth.readResource("data.json");
  return response.json();
}
</script>
```

For an existing specialised API, use the token from `await auth.requireApproval()` as its scoped `X-App-Monitor-Session` (or existing documented bearer header); the API must validate the exact scope on every protected request. Existing integrations using `AppsPasskeyAuth.create({approvalScope: ...})` already delegate approval to the shared client. Never introduce a new app that reads the administrator token.

## 4. Device lifetime and revocation

On the requesting device, match the two words shown in App Monitor and Confirm while signed in using the owner's passkey. The approval continues across reloads, new tabs and admin logout until individually revoked in Login approvals, collectively revoked in Private app registry, or disabled by the owner. Clearing browser storage requires a new approval. Recovery-only administrator sign-ins cannot create durable grants. A compatible legacy dedicated scope may still receive a temporary recovery-authorised grant.

Credentials are scoped browser bearer tokens (not hardware-bound keys); all scripts on the same origin must be trusted. Do not share tokens. Revocation stops subsequent protected reads or writes; it cannot recall downloaded files.

## 5. Existing private scope migration

All 15 established scopes are now managed by the registration API. Their original resource/API permissions remain immutable. The built-in migration records are effective immediately and stored R2 overrides take precedence when an administrator edits them; no manual per-app registration is required.

| Scope | Existing capability |
|---|---|
| maths-coding-guides | Read private guides |
| frenchstories-sync | Publish library/media, sync coverage/reading progress |
| frenchstories-reader | Read library/coverage, sync reading progress |
| frenchstories-dashboard | View dashboard |
| biz-catalog | Read private catalogue |
| version-lab | Read/edit reviews |
| resource-publish | Publish to one specified collection only |
| tang | Read material, update progress |
| nvr | Read private material, edit review notes |
| bubble | Read research data/history |
| ofs | Read snapshots and assessments |
| cbdfb | Read archive |
| translation | Use providers within existing quotas |
| warranty | Manage records, attachments and backups |
| monitor | View daily activity only |

Existing temporary approvals are honoured only for their original lifetime, not silently upgraded. On their next approval, the owner can confirm durable access. Existing custom routes retain their exact checks; App Monitor administrator sessions and sensitive owner routes still require the administrator passkey and keep their separate lifetime.

## 6. Release checklist (required before completion)

- [ ] Private source and public shell separated; no sensitive content or tokens published.
- [ ] Stable app ID registered and verified, or prefilled owner-confirmation link supplied.
- [ ] Shared device client imported; app uses scoped token, not admin credentials.
- [ ] Unauthorised and wrong-scope requests denied by backend.
- [ ] Two-word request and device approval tested; no repeated passkey on an approved browser.
- [ ] Individual and registry-wide revocation tested; disabled app denied.
- [ ] Existing deployment gates retained; GitHub/Pages/Worker results checked.

Return the live URL, registration link if pending, commit and actual deployment/test status. Read the [Apps AGENTS.md](AGENTS.md) and [repository privacy convention](docs/REPOSITORY_PRIVACY.md) every time.
