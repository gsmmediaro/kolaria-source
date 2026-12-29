# Cloudflare deployment from source

Install Bun and Node at the versions specified in the root package manifest on a Linux build host. Run `bun install --frozen-lockfile --ignore-scripts`, `bun run --filter=@kolaria/geo build`, and generate Fumadocs with `cd apps/web && bun run postinstall`. Run the TypeScript checks for web and dashboard.

The web worker is built with its `cf-build` command. The dashboard uses its `cf-build` and `cf-package-split` scripts, plus the dedicated `cf-workflows-build` / `cf-workflows-package` path for durable workflows on Upstash. Use the existing Worker configs for the six dashboard roles and the front router; confirm each artifact's size and deployment compatibility before rollout.

The included configuration uses placeholder account and D1 identifiers. Supply your own account, D1 database, R2 cache buckets and Worker names/bindings in untracked deployment-specific config files. Configure your own secrets through the platform; do not put secret values in Git. The front Worker receives web, dashboard, RPC, API, onboarding, chat and workflows as service bindings; only configure a legacy fallback origin if you control it and have verified the same compliance state. Keep preview/version URLs private or disabled unless their source offer and identity are verified.

Set `NEXT_PUBLIC_SOURCE_RELEASE_URL` to an immutable tag archive or matching release asset before a public build. Record the source commit, artifact digests, Worker version IDs and verified public source URL together. Do not deploy from a directory with untracked source changes. The independent documentation deployment lives under `website-docs`.
