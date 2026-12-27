# Validation — local only, 2026-12-28

- All ten migrations applied to the local-only Wrangler D1 emulator.
- Auth/session expiry, tampered and old token rejection, revocation, login concurrency (8 per IP and 60 overall/15 min), push provider validation and device limits: synthetic tests passed.
- 30 private API handlers covered by server authorization. Actual Worker denied unauthenticated private paths with no-store headers; cross-origin mutation rejected; valid login, logout and replay denial passed.
- 12 concurrent creations, eight identical retry requests, wishlist associations, atomic edit and failure rollback, upload receipt validation, spoofed/oversized/unavailable image rejection, no R2 deletion, cross-photo comment protection: synthetic tests passed.
- 1,501-episode create/update/rollback preserved sequence, time and NULL values. >2,000 rejected before edits.
- Actual local Worker with D1: create/retry, capped 50-row summary list, years-only summary, stats (9.5/10 average, 2 hours and matching taste) and verified milestone result passed.
- Mobile browser in 390px viewport: navigation fits 390px width, no cover navbar, stats visible, draft saved/restored on reload.
- Typecheck and Next build passed; OpenNext Worker artifact built locally. Final npm dependency audit found zero reported vulnerabilities in runtime and development lockfile. This is not a guarantee of zero vulnerabilities or production readiness.
- No production database, bucket, repository, domain or account was accessed or modified. A real backup and correct-account staging remain required before any deployment.
