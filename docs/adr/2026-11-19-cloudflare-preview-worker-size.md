# Cloudflare preview Worker size gate

- Date: 2026-11-19
- Related: `docs/adr/2026-11-19-cloudflare-opennext-preview.md`, tip `ad43acd`

## Context

OpenNext 1.20.17 now produces a green `.open-next` for `apps/dashboard`. Preview deploy still needs a workers.dev Worker before any DNS cutover work.

## Constraints and evidence

- `wrangler deploy --config wrangler.preview.jsonc --minify` (dry-run and live) reports `Total Upload: 103538.09 KiB / gzip: 25966.83 KiB` (~25.6 MiB compressed).
- Live deploy dies after that line with no workers.dev URL; `wrangler deployments list --name kolaria-dashboard-preview` is empty.
- Cloudflare Workers compressed script limit is ~10 MiB on paid plans. Assets (1033 files) upload successfully; the script body does not.
- Minify only moves gzip from ~27.8 MiB to ~25.6 MiB.

## Decision

Treat **Worker compressed size ≤10 MiB** as a hard preview gate. Do not retry production-shaped deploys or DNS work until a measured gzip under the limit exists. Prefer CF-only dependency exclusion/stubs and OpenNext rebuild over Wrangler hand patches.

## Alternatives considered

- **Keep uploading the 25 MiB Worker:** rejected; API/process never yields a deployment.
- **Pages instead of Workers for this preview:** deferred; current path is OpenNext Workers + Hyperdrive bindings already wired.
- **Raise account limits / new paid SKU:** spending / plan change needs Stefan; shrink first.

## Consequences

- Preview URL, secrets sync, and browser compare stay blocked until a smaller bundle lands.
- Next engineering work is bundle composition for `NEXTJS_ENV=cloudflare`, not more deploy retries of the same artifact.

## Reconsider when

- A rebuild measures gzip ≤10 MiB and `wrangler deploy` prints a workers.dev URL.
- Cloudflare raises the account's script size ceiling above our measured size.
- Preview strategy moves off a single OpenNext Worker script.
