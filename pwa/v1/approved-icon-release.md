# Approved home-screen artwork · 30 November 2026

App Monitor: Lighthouse A; Snag: Resolve Progress F; My Apps: stacked tiles; Translation Lab: translation bubbles; NVR Review: reasoning grid; GP Sites: healthcare analytics; Reveal French: French passage reveal. The installed 180/192/512/maskable PNGs are resized approved image artwork, not generated substitutes. Versioned filenames avoid reusing stale icon URLs. Keep historical assets until dependents have migrated.

The registry is the source of truth for the centrally generated manifests. Run `node pwa/v1/generate-manifests.mjs --check` to verify registry consistency and PNG signatures/dimensions. Snag owns its app-local manifest and assets. The private Biz apps link to public icon assets under /Apps/ so strict private-to-public data allowlists do not need widening. Do not add offline caching of NVR or other private assessment data as part of an icon release.

Reveal French and My Apps reuse the existing /Apps/ shared service-worker scope; no competing worker or notification configuration. The shared worker skips caching incoming Reveal French passage query URLs. Verify public assets independently of physical iOS installation; remove and re-add an old icon only after the user has backed up any locally stored data.
