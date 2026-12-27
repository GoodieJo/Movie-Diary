# Security and stress retest — 28 Dec 2026

Scope: exact restored original-style security candidate; disposable local Cloudflare Workers/D1/R2 only. No production account or real data accessed. The separate user preview remains on localhost:3174.

Completed requests: 818. Passed 19/20 checks. The failing check was full image validation.

## Actual test outcomes
- PASS: All private route methods reject anonymous requests and prevent caching — 30/30
- PASS: Two independent sessions and secure cookie flags
- PASS: Tampered and guessed cookies rejected
- PASS: Cross-origin settings and logout rejected
- PASS: 48 concurrent independent entry creates — {'201': 48}
- PASS: 24 repeated requests create precisely one row — {'201': 1, '200': 23}
- PASS: Conflicting retry payload denied
- PASS: Concurrent stale edit protection accepts one update — {'409': 11, '200': 1}
- PASS: 1501 episode single atomic save + retrieval
- PASS: 2001 episode payload rejected
- PASS: Wrong types and oversized input denied
- PASS: Pagination capped at 50, malformed year denied
- PASS: SQL-looking search treated as data
- PASS: Invalid push endpoint blocked without sending
- PASS: Forged image MIME rejected
- PASS: Valid tiny image stored in isolated local R2
- FAIL: Full image decode / invalid CRC — 200
- PASS: 600 mixed authenticated read requests with 12 concurrent clients — {'statuses': {'200': 600}, 'median_ms': 186, 'p95_ms': 266, 'max_ms': 358}
- PASS: Revocation blocks replay, other session unaffected
- PASS: 80 incorrect logins bounded by global throttle, no 5xx — {'401': 6, '429': 74}

Fresh npm audit: zero reported runtime/development vulnerabilities; offline regression suites passed. Not a guarantee of absence of flaws or of production throughput.

## Residual risks and recommendations
1. High privacy risk: lib/uploads.ts uses public-style R2 URLs. If public access is enabled, access to a direct URL is not gated by the diary session. Actual live bucket exposure was not checked. Preserve all prior URLs/keys with a verified backup and authenticated media mapping before changing bucket access.
2. Confirmed: structurally valid but corrupt PNG was accepted by local upload validator. Add a trusted decode/re-encode service, strip metadata (including EXIF/GPS), verify size/dimensions, and fail closed. Preserve original legacy files until safely migrated.
3. Bound authenticated writes/uploads and list endpoints, in particular wishlist and photo comments. Add per-session/IP rate limits and storage budgets; no data deletion as cleanup without verified inventory.
4. Add tested CSP and restrict outbound media URLs; current no-referrer and secure cookies are positive controls. Unused TMDB integration is server-only candidate for removal or tighter bounds; do not re-enable automatic entry.
5. Production migration, correct-account verification, backup/restore, actual R2 permissions and deployment remain outstanding. No confirmed authorization bypass or SQL injection was found in local tests.
