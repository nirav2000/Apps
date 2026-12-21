# Apps repository instructions

## Mandatory private app registration (all chats and agents)
Before writing or publishing any new private app, read [PRIVATE-APP-REGISTRATION.md](PRIVATE-APP-REGISTRATION.md) and the [private-to-public release convention](docs/REPOSITORY_PRIVACY.md). This is the canonical path, not an optional suggestion.

1. Develop in a private source repository (normally `nirav2000/Biz/ideas/<appId>/`). Publish only the public shell to the approved GitHub Pages destination.
2. Use the existing shared `https://nirav2000.github.io/Apps/device-client.js` via `AppDevice.client(appId)`. Do not duplicate auth, add an app-specific passkey flow, or read the App Monitor administrator session from local storage.
3. Register the app ID, public URL and exact private resource allowlist through App Monitor's registration API; default to `until-revoked`. If a passkey-authorised API session is unavailable, provide the owner a **prefilled registration link** (generator in the guide) and clearly mark registration as pending until owner confirmation. Never put credentials in a link or Git.
4. Use the generic private resource gateway for ordinary read-only files. Existing/specialised APIs must retain exact backend scope checks; registration is not permission to widen them. Do not edit the shared Worker simply to add another ordinary private reader.
5. Test public-shell access, denied anonymous/wrong-scope reads, successful two-word approval, persistence, individual and app-wide revocation. Keep guarded deployment and rollback. Do not claim registration or live verification without evidence.

A private source repository, Firebase account login, and App Monitor device approval are different things. Preserve existing user-role and Firebase data rules; do not grant permanent administrator sessions.
