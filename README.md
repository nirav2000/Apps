# Apps

A no-framework HTML/CSS/JS dashboard that aggregates GitHub Pages apps into one place.

## Features

- [Home Automation Studio](home-automation/): four contrasting dashboard designs, an eight-way linked thermostat control playground (including real rotary dragging and sliders), 17 automation workstreams, secure integration roadmap, and browser-local design feedback. **Prototype only; no actual devices connected.**
- Curated app blurbs for `nirav2000` repositories with GitHub Pages enabled.
- Reusable dashboard brand system in `dashboard_brand/` with generated animated SVG previews.
- Static generated SVG artifacts committed under `dashboard_brand/previews/`.
- Live fallback screenshot-style previews (with GitHub OpenGraph fallback if images fail).
- Improved aligned controls with live filtering by app/repository name.
- Sorting by name or latest update.
- Direct links to each deployed app and source repository.
- Fallback mode for other usernames/orgs using live GitHub API discovery.

## Repository privacy (private-by-default)

App Monitor includes a passkey-protected [Repository Privacy Register](app-monitor.html#repositoryPrivacy) with live GitHub visibility, Pages flags, exposure reviews, shared-library dependencies, secrets-audit states and migration readiness. New apps should be created **private from the first commit**; existing repositories are **not automatically made private**. Internal records are stored behind the App Monitor Worker, not in the public static website. The register's current coverage and the additional read-only GitHub credential required for private repositories are documented in [Repository Privacy](docs/REPOSITORY_PRIVACY.md).

A fail-closed [private-to-public Pages workflow template](docs/templates/private-app-publish.yml) documents how validated builds can publish only approved public assets without revealing the private development repository.

## Mandatory private app registration

For every private app, follow [PRIVATE-APP-REGISTRATION.md](PRIVATE-APP-REGISTRATION.md) and [AGENTS.md](AGENTS.md): register the app once through [App Monitor](https://nirav2000.github.io/Apps/app-monitor.html#appRegistration), use `device-client.js`, and keep private resources behind scoped server access. The registration API and prefilled approval form replace per-app Worker edits. New device approvals remain valid until revoked following passkey confirmation; administrator sessions remain separate. The developer guide includes the draft-link generator and release checklist.

## Architecture and monitoring review

See [APP_REVIEW.md](APP_REVIEW.md) for the living register covering app persistence, Firebase projects/databases, authentication, Firebase usage instrumentation, App Monitor identity/device linkage, and the implementation backlog.

## Run locally

Open `index.html` in a browser.

## Regenerate branded previews

```bash
python dashboard_brand/generate_previews.py
```
# Automatic discovery

On every dashboard load, the curated catalogue is merged with all public repositories that GitHub reports as having Pages enabled. Existing titles, descriptions and previews are preserved; new apps use the repository name and description. No token or scheduled job is required. A last-successful local cache keeps discovered apps visible during API outages or rate limits. Private repositories and apps hosted elsewhere are not automatically discovered.


## Shared plug-and-play modules

The Apps repository is the single-source library for cross-app capabilities:

- `apps-auth.js` — canonical device identity and app/central identity bridge.
- `apps-account.js` — reusable Firebase account lifecycle: anonymous protection, email/password sign-in, verification, reset, sign-out and deletion hooks.
- `apps-privacy.js` — shared privacy preference storage/events for optional analytics and personalised monitoring.
- `apps-billing.js` — provider-neutral billing client; each app supplies its authenticated billing endpoint and entitlement adapter.
- `apps-pronunciation.js` — reusable microphone waveform, generated or teacher-recorded acoustic reference, speech comparison, rhythm/intonation analysis and pluggable pronunciation-scoring UI. `pronunciation-worker.js` securely generates default reference audio. Standalone test: `pronunciation-demo.html`.
- `version-lab/` — developer-only full shared Version Lab subsystem: central UI, release capture, immutable snapshots, source/history metadata, compatibility contracts and reusable GitHub workflow. Beyond100 is the reference implementation for its target richness.
- `apps-version-lab.js` — **legacy/thin v1 browser module** retained for existing Openday compatibility while the full shared Version Lab is validated. Do not use for new integrations.
- `platform/v1/` — versioned Apps Platform integration contract and lazy capability loader for new integrations.\n- `validation/` — recursive JS/JSON/Python and local-asset validation plus Playwright browser smoke tests, exposed through a reusable GitHub Actions workflow.
- `apps-platform.js` — legacy convenience loader retained while apps migrate deliberately.
- `app-monitor.js` and `firebase-usage-monitor.js` now support opt-in privacy gates, enabled per public-facing app.

App repositories should keep authorization rules, domain data and provider-specific backend logic local, while importing these common modules instead of cloning account/privacy/billing/pronunciation code.


## Developer-only Version Lab

The full Version Lab is intentionally separate from product applications. Normal release builds must not expose a Version Lab button or route. Developer access is through `version-lab/`, protected by the App Monitor administrator session. See `version-lab/README.md`, `version-lab/INTEGRATION.md` and `version-lab/AI_AGENT_CONTRACT.md`.


## Shared release validation

Reusable release-safety tooling lives in `validation/` and the reusable workflows under `.github/workflows/`.

It provides:

- recursive syntax/data/asset validation;
- Playwright smoke tests;
- app-specific regression scenarios using a shared runner;
- sync/state **quiescence** testing;
- request/payload and Firebase-operation budgets;
- machine-readable release-gate CI reports;
- bounded local/staging load testing with production protection.

Consuming apps should keep only their own `validation.config.json` and domain-specific scenario fixtures. OpenDay is the reference consumer.

See `validation/README.md` and `shared-libraries.html`.

## Biz business applications in the dashboard

The public [Apps dashboard](https://nirav2000.github.io/Apps/) now explicitly lists the public `GPSites/` and `SightReadStudio/` folders, even though they share deployment repositories with other apps. The catalogue merge uses each app's **live URL** as its identity, not the source repository URL.

The **My Biz applications** section uses the existing App Monitor administrator passkey. It shares the `app-monitor.admin-session.v2` browser session and verifies that a session was created using a real passkey, not a recovery token. Unauthenticated visitors cannot read the private Biz manifest or private app cards. Signing out also ends that shared App Monitor session.

The private source of truth is `nirav2000/Biz/apps-manifest.json` (owner-only). The App Monitor Worker route `GET /app-monitor/apps-catalog` verifies the passkey session on the server, reads the manifest through a server-side GitHub read credential and emits only validated titles, descriptions, status and links. It does **not** expose raw data, private source code, diagrams, tokens or a student's assessment records. Private prototypes get a source link but no false live-app link. New Biz ideas should register in that manifest as part of their creation.

### One-time backend token configuration

Use a GitHub fine-grained token granting **Contents: Read-only** to **`nirav2000/Biz` only**, saved directly as a **Cloudflare Worker secret** named `BIZ_CATALOG_GITHUB_TOKEN` for `apps-monitor-api`. Do not add the token to Git, the public site, or a chat message. The Worker can reuse an already configured `REPOSITORY_PRIVACY_GITHUB_TOKEN` or `NOTES_GITHUB_ISSUES_TOKEN` **only if** that credential has read access to the private Biz repository. Without a suitably authorised Worker secret, the private section fails closed with an explicit configuration message.

Publishing an app requires a separate reviewed public-only GitHub Actions workflow. A private source folder and its protected data are not made public just by appearing in the passkey catalogue. In particular, NVR assessment data stays entirely outside GitHub Pages.

### Automatic public folder discovery

The public dashboard also reads the public Git tree of `nirav2000/nirav2000.github.io` and finds each **root-level folder with its own `index.html`**. This discovers future independent hosted apps without confusing them with the Pages repository root. Existing curated blurbs/previews win over generic discovered entries, and discovery failure does not remove saved entries. Private directories are **never** crawled or auto-published. The Biz passkey catalogue is a separate, authenticated server-side lookup.

### French course / cloud evidence pilot (23 November 2026)

- `french-teaching/v1/` is a versioned **additive** French teaching module for Next French: French alphabet, rich bilingual grid, CUDDLES, PROFS examples, high-frequency connectives, controlled translations, speech coaching, 1/3/7-day review and learner evidence. See `french-teaching/v1/README.md`.
- `learning-evidence/v1/firestore-cloud.js` is an **opt-in** immutable Firestore evidence transport (one event/document, owner-only path), tested for two-device merges and account isolation. It does not change existing consumers or Firestore rules. See `learning-evidence/v1/README.md`.
