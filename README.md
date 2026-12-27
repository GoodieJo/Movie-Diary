# Movie Diary — local security and reliability candidate

This is a separate local review copy. The existing production checkout and its Cloudflare resources have not been changed. The UI retains the original design; the visual mockup is a separate pending design decision.

## Architecture
- Next.js 16.5.3 (React 18 compatible), Zod 4.6.7, OpenNext Cloudflare adapter 1.21.2, Wrangler 4.177.0.
- D1 stores movies, diary entries, episodes, photos metadata, album photos/comments, wishlist, settings, push subscriptions and security metadata. Existing record IDs remain stable.
- R2 stores uploaded images. New uploads are bounded, content validated, retry-safe via immutable upload receipts. Removing diary/album metadata does not delete underlying R2 objects automatically. A safe private-media migration and orphan cleanup are separate operations; original image URLs are unchanged.
- Shared password format stays unchanged. New sessions use a signed random token, a hashed session record, thirty-day expiry, revocation and per-IP/global login throttling. All private APIs enforce server-side session authorization and no-store response headers. Existing old cookies require login once.
- D1 writes use atomic batch transactions with retry tokens for entry/episode/photo/wishlist operations; optimistic edit version prevents stale overwrite. Long series up to 2,000 episodes use a single JSON-backed insert instead of one SQL statement per episode. No existing series is automatically truncated.
- Queries use fixed page bounds, indexed dates/stable ordering, compact timeline pages, debounced cancellation-aware search and a short private stats cache. Existing milestones remain. Time together uses recorded viewing times, movie-runtime fallback, and recorded episodes; unknown durations are not fabricated. Taste matching is ratings within one point.
- Draft autosave is tab-scoped sessionStorage, cleared when locking/unlocking after a successful save; no private draft is sent to an external service. Manual entry remains; no new TMDB automatic entry integration.

## Local review only
Requires Node.js >=22.19 and package lockfile. Run from this clean copy, not the live project.
1. npm ci --ignore-scripts
2. Set an isolated synthetic password hash in .env.local for Next dev or .dev.vars for local Worker preview. Use scripts/hash-password.mjs to generate a hash; never reuse the live password for QA. Never commit secrets.
3. npm run db:local (verified local-only D1 ID and R2 bucket in wrangler.local.jsonc; remote bindings disabled).
4. npm run build:cf
5. npm run preview:cf (local only) or npm run dev. Use localhost rather than 127.0.0.1 in the browser for the canonical origin.
6. node --experimental-sqlite scripts/test-auth-security.mjs and node --experimental-sqlite scripts/test-safe-mutations.cjs.

The production deployment, remote migration and remote seed scripts are deliberately disabled. The local example bindings are NOT production IDs.

## Data-safe release checklist — do not run until the owner approves the correct account
- Confirm the GitHub repository, Cloudflare account and live site. The user's current logged-in accounts are for a different project; do not push, deploy, switch profiles or issue remote DB operations there.
- Verify the intended D1 database ID and PHOTOS_BUCKET binding from the existing deployment. Preserve the actual bucket and database and the current public domain/URLs.
- Export the live D1 database to a private backup; verify it can be restored in an isolated test database. Record row counts per table, ID/reference integrity, image URL samples and R2 inventory. Record a recovery checkpoint before any write. Avoid exposing exports, hashes, personal notes or photos in logs or Git.
- Review and dry-run only new 0008_auth_sessions.sql, 0009_safe_mutations.sql and 0010_query_indexes.sql against a copy of the current production schema/data. They are additive: no DROP, DELETE of historical records or rebuilding old tables. Don't reapply old migrations or run seed scripts on real data. Preserve all unrecognized rows.
- Stage the Workers adapter as a separate protected staging environment with copied synthetic/authorized backup data and correctly scoped secrets. Verify actual origin/cookies, D1 bindings and R2 image URLs, link continuity, uploads, settings, comments, wishlist, long series, all existing routes and backups.
- Compare pre/post data counts and constraints; validate no orphan references, no lost episode/photo associations. Verify the exact production domain and account before switching traffic. Retain the prior Pages deployment and recovery/export checkpoint for rollback.
- Do not assume public R2 image URLs are private. Plan the separate authenticated media proxy migration with verified mapping and safe rollback before changing bucket visibility. The current candidate deliberately keeps old links working.


## Existing Pages deployment
A tested compatibility packaging step (`npm run build:pages`) packages the Next/OpenNext Worker and static assets for Pages advanced mode, keeping the original Pages origin, encrypted password and notification settings, and existing production D1/R2 bindings. This is a compatibility integration rather than OpenNext's standard Workers deployment. Verify it in local Pages and then via a preview before any production rollout. Pages auto-build must use `npm run build:pages`, Node 22.22.0 and output `.vercel/output/static`. Do not connect preview to the real diary or add secrets to Git. New migrations must be applied separately only after backup/restore verification; this build does not migrate the database.
