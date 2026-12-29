# Workflows on Cloudflare via Upstash World

- Date: 2026-11-22
- Related: `reports/kolaria-workflows-cf.md`, `feat/kolaria-workflows-cf`
- Supersedes: omit

## Context

Kolaria durable jobs use Vercel Workflow SDK (`workflow@^4.8.8`, `"use workflow"` / `"use step"`, `start()` from `workflow/api`). Railway must be retireable for app traffic without losing those jobs. The dashboard Worker size path keeps `withWorkflow` off the pages Worker (~58 MiB target). Workflows need a separate CF-capable runtime.

## Constraints and evidence

- Default world resolution (`@workflow/utils` `resolveWorkflowTargetWorld`): `WORKFLOW_TARGET_WORLD`, else `vercel` when `VERCEL_DEPLOYMENT_ID` is set, else **`local`**. Kolaria has no `WORKFLOW_TARGET_WORLD` today, so Railway runs **`@workflow/world-local`** (disk under `.workflow-data/`). That world cannot run on Workers (no durable local FS).
- Official `@workflow/world-cloudflare` on npm is a **0.0.0 seed** (unusable).
- Community `@fantasticfour/world-cloudflare` (DO + Queues + KV) is CF-native but needs a custom Worker entrypoint that re-exports Durable Object classes. OpenNext generates the entrypoint, so wiring DOs is a packaging fight.
- Community `@fantasticfour/world-upstash` reuses Kolaria existing `UPSTASH_REDIS_*` and `QSTASH_*`. Queue deliveries are HTTP via QStash into `/.well-known/workflow/v1/{flow|step}`.
- QStash mode publishes to a **single** `QSTASH_TARGET_URL` (body carries `queueName`). Loopback mode already demuxes by kind. Production needs a small demux route in front of flow/step.
- Front router `WEB_PREFIX` includes `/.well-known`, so `/.well-known/workflow*` would hit marketing unless routed earlier to a workflows Worker.
- Webpack-with-workflow dashboard measured **~76 MiB** Total Upload; workflow graph alone was ~17 MiB of that. Dedicated workflows Worker is the size strategy.

## Decision

Run Workflow SDK on a **dedicated preview Worker** (`kolaria-dashboard-workflows-preview`) with `withWorkflow` enabled, `WORKFLOW_TARGET_WORLD=@fantasticfour/world-upstash`, and a demux route at `/api/workflows/world-qstash` as `QSTASH_TARGET_URL`. Route `/.well-known/workflow*`, `/api/workflows*`, and `/api/internal/workflows*` to that Worker from the front proxy (service binding). Keep Railway/DNS untouched until cutover orchestration.

## Alternatives considered

- **Replace `start()` with direct QStash to `/api/workflows/*`:** drops step replay, hooks, and SDK durability; rewrites every workflow. Rejected.
- **`@fantasticfour/world-cloudflare` (DO):** best CF-native fit long-term, but OpenNext entrypoint/DO export cost is too high for the first cut. Revisit when OpenNext supports DO exports cleanly or we own the workflows entrypoint.
- **Monolith dashboard with `withWorkflow` on CF:** fails the ≤64 MiB uncompressed gate (~76 MiB measured).
- **Wait for official `@workflow/world-cloudflare`:** seed package only; blocks Railway retirement.

## Consequences

- Workflows keep the existing SDK surface; dashboard pages Worker can stay under the size gate without the durable plugin.
- New deps: `@fantasticfour/world-upstash`. Ops depends on Upstash Redis + QStash availability and correct `QSTASH_TARGET_URL`.
- Front must special-case workflow paths before the marketing `/.well-known` prefix.
- Dashboard callers of `start()` that do not run on the workflows Worker need a remote/service-binding path once `withWorkflow` is removed from the pages build (owned with the webpack size cut).

## Reconsider when

- Official `@workflow/world-cloudflare` ships a real release, or OpenNext makes DO exports trivial for `@fantasticfour/world-cloudflare`.
- Upstash world cannot meet latency/reliability needs, or QStash single-URL demux proves fragile in production.
- A measured workflows Worker still exceeds 64 MiB uncompressed and needs a thinner `apps/workflows` package.
