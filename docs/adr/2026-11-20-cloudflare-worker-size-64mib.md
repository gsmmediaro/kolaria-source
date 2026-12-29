# Cloudflare Worker size gate is 64 MiB uncompressed

- Date: 2026-11-20
- Supersedes: `docs/adr/2026-11-19-cloudflare-preview-worker-size.md`

## Context

Preview deploy was blocked on Worker size. An earlier record treated ~10 MiB gzip as the hard gate.

## Constraints and evidence

- Cloudflare docs (2026-09+): compressed script caps removed; Free and Paid both allow **64 MiB uncompressed**.
- Measured minified preview Worker: **101.11 MiB** uncompressed (`Total Upload: 103538.09 KiB`).
- Two shrink cuts (`a74afbf`, `8ecf848`) left OpenNext `handler.mjs` at **99.45 MiB**; metafile shows 96% of the Worker is that single handler blob.

## Decision

Treat **64 MiB uncompressed Total Upload** as the preview gate. Do not expect a Workers plan upgrade to raise it. Prefer Railway for the full dashboard until a multi-worker or thinner CF entry fits under 64 MiB.

## Alternatives considered

- **Keep optimizing only Shiki/prettier stubs:** rejected after two measured no-ops against Turbopack's monolithic handler.
- **Pay for a higher script-size SKU:** not available; Free and Paid share 64 MiB.

## Consequences

- Preview workers.dev URL stays blocked until the uncompressed Worker is under 64 MiB.
- Next work is split/thin-entry design, not more alias-only rebuilds of the same graph.

## Reconsider when

- A rebuild measures Total Upload under 64 MiB and deploy prints a workers.dev URL.
- OpenNext multi-worker packaging lands for this app.
