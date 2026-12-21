# Apps repository instructions

New private apps must use the shared App Monitor device client and the administrator-managed registration API. See [PRIVATE-APP-REGISTRATION.md](PRIVATE-APP-REGISTRATION.md). Do not duplicate authentication or ship private data/credentials via Pages. For ordinary read-only resources, register and use the generic scoped gateway instead of modifying Worker source for each new app. Keep existing release gates and verify denied unauthenticated and wrong-scope access as well as revocation. For specialised APIs, maintain explicit least-privilege routes.
