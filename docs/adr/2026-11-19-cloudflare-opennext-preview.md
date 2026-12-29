# Cloudflare OpenNext preview path for dashboard

- Date: 2026-11-19
- Related: branch `chore/cloudflare-preview-migration`, `docs/cloudflare-preview-plan.md`, commits `e9d5444` / follow-up OpenNext bump

## Context

Migrate `apps/dashboard` compute from Railway to Cloudflare Workers via OpenNext, starting with a **preview** worker on workers.dev. Postgres stays on Railway through Hyperdrive. Production DNS and Railway must stay untouched until an explicit cutover GO.

## Constraints and evidence

- Preview worker must have **no** custom domain routes; prod `wrangler.jsonc` still lists `app.kolaria.com` and must not be used for preview deploys.
- Railway Dockerfile must keep building without `output: "standalone"`. OpenNext needs standalone, so it is gated only on `NEXTJS_ENV==="cloudflare"`.
- Windows OpenNext/esbuild failed with hundreds of resolve errors and platform-mismatched workerd copies. A separate WSL-native clone (`~/kolaria-cf`) with its own `bun install` is required; do not mix Linux/Windows `node_modules`.
- Hand-patching `@opennextjs/cloudflare` `bundle-server.js` (sharp/resvg aliases, stubbing `pg-cloudflare`) caused relative-path alias collisions and incomplete nested `pg-cloudflare` traces (`dist/empty.js` only).
- Upstream `@opennextjs/cloudflare` **1.20.15–1.20.17** changelog fixes the Hyperdrive/`pg-cloudflare` workerd-copy path and leaves `cloudflare:*` external. Installed attempt: **1.20.17** + Next **16.4.6** + wrangler **^4.148.0**, no hand patches, real `pg-cloudflare@1.4.0`.
- That clean rebuild still failed: Next compile started, then the WSL build died without producing `server-functions/default/handler.mjs` (process gone / `/tmp` wipe). Earlier 1.20.6 esbuild failures still showed sharp/resvg `.node` and nested `pg-cloudflare` resolve errors.
- Orchestrator rule: after one clean upstream attempt fails, stop further hand patches and report.

## Decision

- Ship a dedicated preview Wrangler config (`wrangler.preview.jsonc`, worker `kolaria-dashboard-preview`, workers.dev only).
- Prefer upstream OpenNext **1.20.17+** (and its required Next floor) over local esbuild patches; keep real `pg-cloudflare` for Hyperdrive (no stub).
- Build in a Linux-native tree; deploy artifacts with Windows Wrangler only after a green `.open-next`.
- Gate Cloudflare-only Next settings (`output: "standalone"`, sharp/resvg external omission) behind `NEXTJS_ENV=cloudflare` so Railway remains unchanged.
- Do not change DNS or stop Railway until preview is green and Stefan gives cutover GO.

## Alternatives considered

- **Always-on `output: "standalone"`:** rejected; would change the Railway image layout.
- **Stub `pg-cloudflare`:** rejected for Hyperdrive; stub poisoned bun resolution and hid DB-backed failures.
- **Continue patching OpenNext `bundle-server.js`:** rejected after repeated esbuild collisions; upstream 1.20.17 is the supported path.
- **Build OpenNext on Windows:** rejected; platform/workerd and resolve noise made it non-viable.
- **Deploy via prod `wrangler.jsonc`:** rejected; would attach `app.kolaria.com`.

## Consequences

- Preview and prod Wrangler configs stay separate; cutover is an explicit later step.
- Dependency floor for CF builds rises (Next ≥16.4.5, OpenNext 1.20.17, wrangler ≥4.148).
- Sharp/resvg still need a Worker-safe strategy (stubs via Turbopack alias or Images binding); native `.node` cannot ship.
- No preview URL yet; next attempt needs a more reliable Linux host/log capture than the flaky WSL session that died mid-`next build`.

## Reconsider when

- OpenNext publishes a documented sharp/resvg Workers path that removes stub aliases.
- A clean Linux CI/Instabox OpenNext build produces `handler.mjs` on this app.
- Cutover GO is approved (DNS / `app.kolaria.com` routing).
- Postgres moves off Railway Hyperdrive, or Redis/Upstash binding choices change the Worker shape.
