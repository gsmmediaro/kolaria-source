# Kolaria corresponding-source release

Kolaria is an independently operated application derived in part from Notra. See `NOTICE.md` and the complete `LICENSE` for attribution and AGPL-3.0 terms. Use the exact commit archive linked by the deployed application to identify its corresponding source. This repository does not certify legal or runtime compliance.

## Build prerequisites

Use Bun 1.4.0, Node.js 24.11.1, and an isolated PostgreSQL instance. The repository includes the dashboard, public web, API, agents, Cloudflare routing and shared libraries, plus database schemas/migrations, build and worker-splitting scripts and dependency lockfile. Supply your own test-only service credentials based on `.env.example`, `apps/web/.env.example`, and `apps/dashboard/.dev.vars.example`; do not use the operator's production accounts.

- Install with `bun install --frozen-lockfile --ignore-scripts`. For normal local development, the optional Effect checkout is obtained by `bun run prepare` from its upstream repository.
- `bun run --filter=@kolaria/geo build`
- `cd apps/web && bun run postinstall && bun x tsc --noEmit`
- To regenerate the independent brand assets and app icons from the included licensed SVG, run `cd apps/web && bun scripts/generate-kolaria-brand-assets.mjs` from the repository root after installing dependencies.
- `cd apps/dashboard && bun x tsc --noEmit`
- Build web and dashboard separately using their package scripts. The Cloudflare production builds use their `cf-build` scripts and the dashboard split packaging scripts. Review `docs/adr` and `docs/cloudflare-preview-plan.md` for architecture.
- The committed SQL migration sequence assumes existing base tables; on a fresh isolated database generate DDL from the provided schema (`bunx drizzle-kit export --config packages/db/drizzle.config.ts`), apply tables/types, indexes, then foreign-key constraints. Do not run migration or schema push against production.

For a real release, configure `NEXT_PUBLIC_SOURCE_RELEASE_URL` to the verified matching free download, and ensure the website, dashboard and preview endpoints expose that source. This snapshot omits unrelated workspace applications, private agent tooling and generated archives. The independently maintained documentation deployment is handled separately. Any required source material omitted here must be restored before this snapshot can qualify as Corresponding Source; build and license review are mandatory.
