# Lazy bundling for the default Cloudflare worker

This document describes the custom lazy-bundling deployment of the default
dashboard worker: what it is, why it exists, how to build it, what it deviates
from, and what it does not solve.

## Why

Stock `@opennextjs/cloudflare` flattens the entire Next.js server — every
route, every webpack chunk, and the node_modules require closure — into one
`worker.js` (65.9 MiB uncompressed for this app). workerd compiles every
uploaded module at isolate startup, and this app's sequential traffic shows
near-zero isolate reuse, so almost every production request paid the full
parse+boot cost of the monolith before any application code ran.

Measured baseline cpuTime (wrangler tail, stock bundle, medians):

| route | baseline CPU |
|---|---|
| /icon0.svg | ~1000–1100ms |
| /reset-password | ~1400ms |
| /login | ~1600–1900ms |

The stock monolith is also over the 63.9 MiB upload cap today, which is why
the split-worker topology exists.

## Measured result (lazy, preview worker)

Cold first-hit cpuTime on a fresh isolate immediately after redeploy (includes
lazy module loading; n=1 per route by nature of deploy-and-hit-once):

| route | lazy cold | baseline cold |
|---|---|---|
| /icon0.svg | 60ms | ~1000–1100ms |
| /reset-password | 178ms | ~1400ms |
| /login | 297ms | ~1600–1900ms |
| /kolaria/geo/personas | 1099ms | n/a (monolith undeployable) |

Warm medians (n=5 per route, interleaved same-session,
`bash ~/measure-preview.sh final-check`):

| route | lazy warm median | samples |
|---|---|---|
| /icon0.svg | 15ms | 50,50,10,15,7 |
| /reset-password | 13ms | 156,11,166,6,13 |
| /auth/banned | 8ms | 38,28,4,5,8 |
| /login | 40ms | 447,228,27,40,28 |

(First-hit outliers inside the warm runs are fresh-isolate colds interleaved
by the platform.) Warm TTFB dropped from 1.4–2.4s to 0.12–0.32s.

Deploy tree: **59.9 MiB uncompressed**, under the 63.9 MiB cap, in the
production-split shape (carved routes excluded).

## How to build

From `apps/dashboard`, on a clean checkout after `bun install`:

```sh
bun run cf-build          # stock OpenNext build, produces .open-next/
node scripts/cf-lazy-bundle.mjs   # two-pass lazy bundling + patch mirror
node scripts/cf-stage-lazy.mjs    # stages .open-next/lazy-deploy/
wrangler deploy --config wrangler.preview-lazy.jsonc --no-bundle   # preview only
```

The deploy must use `--no-bundle`: the tree is already final-form modules,
typed by the `rules` in the config (`.mjs` = ESModule, `.js`/`.cjs` =
CommonJS, `.json` = Text).

## Scope: default worker only

This lazy pipeline applies ONLY to the default worker (the route tree under
`app/`, minus the carved groups). The split workers in production —
`api`, `chat`, `rpc`, `workflows`, `onboarding` — are SEPARATE builds with
their own wrangler configs and still build/deploy the stock way
(`cf-bundle-split-functions.mjs` + `cf-package-split-workers.mjs`). Applying
the same lazy treatment to them is a follow-up mission, not part of this
change.

Correspondingly, the staging step EXCLUDES the carved route groups
(`app/api`, `app/rpc`, `app/onboarding`, `app/.well-known`) from the default
worker's deploy tree — they are served by the split workers in production.

## Fork-level deviations from stock OpenNext

Everything below deviates from what `@opennextjs/cloudflare` produces.
Each deviation exists because of an experimentally proven workerd platform
constraint:

1. **Lazy route loading.** Route/page files are not inlined into the handler.
   `requirePage`/`NodeModuleLoader.load()` chains emit runtime requires of
   individual uploaded CJS modules. handler.mjs: 4.4 MiB → 0.13 MiB.
2. **`next` package externalization.** Next runtime files are uploaded as
   separate CJS modules rather than inlined. This also unifies module-scoped
   singletons (stock had two divergent copies — a latent correctness bug).
   Scoped to `next` only: adapter deps like effect v4 are ESM-only and cannot
   compile as CJS, so they stay inline where esbuild processes them.
3. **Specifier rewriting.** workerd does no upward node_modules resolution and
   no extension/index resolution in uploaded CJS. Every bare or extensionless
   require in every uploaded file is rewritten to an exact relative or
   `/`-absolute path at staging time.
4. **ESM-only `.js` dropping.** Validation compiles all uploaded modules
   eagerly; a `.js` file with top-level ESM syntax typed CommonJS hard-fails
   the deploy (error 10021) and could never satisfy a require regardless.
   210 such files (4.47 MiB, mostly effect) are dropped. Their packages serve
   carved split-group routes, not this worker.
5. **cf-stubs CJS transform.** Repo-authored stubs (undici, ws — `file:`
   deps) are ESM-authored but required from CJS webpack chunks. Staging
   esbuild-transforms them to CJS in place.
6. **Dynamic-import pre-bundling.** Dynamic `import()` does not work at all
   from CJS-typed modules in workerd (parent module URL undefined — verified
   for relative and absolute specifiers). Webpack emits
   `a.exports = import("pkg")` for `@ai-sdk/code-mode`, `@ai-sdk/devtools`,
   `evlog/next/instrumentation/create`. Each package is pre-bundled into one
   `.cjs` at staging and the call rewritten to
   `Promise.resolve(require("./path.cjs"))`. `import.meta.url` is pinned with
   `--define` because esbuild's CJS output erases it and
   `@ai-sdk/code-mode` feeds it to `createRequire()` at module scope.
7. **Dead-variant trimming (11.67 MiB).** Files dropped only with a reachable
   guard proving deadness in production:
   - `*.dev.js` next runtime variants — selected behind `NODE_ENV` checks in
     next-server, which is production here.
   - `*-turbo*.runtime.prod.js` — behind a literal `if (false)` in the prod
     branch of `module.compiled.js`.
   - `compiled/next-devtools` — dev-only tooling.
   - `-experimental.runtime.prod.js` — gated on `__NEXT_EXPERIMENTAL_REACT`;
     the app uses react 19.2.8 stable with no experimental flags.
   - react-package `.development.js` files whose `.production.js` twin is
     itself in the closure.
8. **Patch mirror.** The deploy tree uses the adapter-patched copies of every
   file esbuild processed (captured by a catchall ContentUpdater during
   bundling), not the raw npm sources — the patches are required for workerd
   compatibility.

## Known limitations — read before expecting too much

- **Heavy routes still pay ~1000ms cold.** Warm renders are cheap (43–128ms
  measured on /kolaria/geo/personas), but sequential heavy traffic never
  warms: the working hypothesis, supported by measurement, is that heavy
  renders retire their isolate (memory pressure), so every heavy request is a
  cold start paying the lazy-graph load. This is platform-level isolate
  lifecycle, NOT something lazy bundling can fix. Follow-up mission: memory
  diet (per-isolate footprint reduction) to improve isolate survival.
- **Chunk content is not reducible in any topology.** 524/533 chunks
  (38.1/38.1 MiB) are reachable across routes; even excluding all split-group
  routes, 497/533 (37.1 MiB) remain reachable through the shared dashboard
  shell vendor chunks. Size came from dead-variant trimming and the carve,
  not chunk elimination. Follow-up mission: chunk content reduction.
- **Unresolved optional-dep specifiers** (left as-is, all in dead or
  conditional branches, consistent with stock behavior):
  react-server-dom-webpack/client, @aws-sdk/signature-v4-crt/v4a, neverthrow,
  uncrypto, ajv runtime paths, cbor-extract.
- **resvg/sharp WASM** cannot instantiate in workerd (code generation
  disallowed). The cf-stubs degradation paths handle this; pages render fine.
- **skills/content cold cost** includes parsing the 1.4 MiB code-mode
  pre-bundle (~2.4s cold once measured). These are heavy routes regardless.
