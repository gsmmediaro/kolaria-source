/**
 * cf-stage-lazy.mjs
 *
 * Stages the lazy deploy tree after cf-lazy-bundle.mjs has run.
 *
 * Layout mirrors .open-next so worker.js relative imports keep working:
 *
 *   .open-next/lazy-deploy/
 *     worker-entry.mjs                 <- bundled entry (worker.js + middleware + glue)
 *     server-functions/default/handler.mjs   <- re-export shim
 *     server-functions/default/apps/dashboard/handler.mjs  <- lazy handler (ESM)
 *     server-functions/default/apps/dashboard/page-loader.cjs
 *     server-functions/default/apps/dashboard/.next/**     <- lazy CJS route tree
 *     server-functions/default/node_modules/**             <- closure-only runtime deps
 *
 * Runtime resolution in workerd has no upward node_modules walk, so every bare
 * require in every uploaded CJS file is rewritten to an explicit relative path.
 * Only the actual require closure of the tree's bare specifiers is copied
 * (~3 MiB instead of the full 41 MiB traced node_modules).
 *
 * workerd deviations this staging step compensates for (each experimentally
 * proven in preview; do not "simplify" them away):
 *  - No upward node_modules resolution and no extension/index resolution:
 *    bare and extensionless specifiers are rewritten to exact upload paths.
 *  - Startup validation (error 10021) compiles ALL uploaded modules eagerly:
 *    any .js file with top-level ESM syntax, typed CommonJS by the upload
 *    rules, hard-fails the deploy. Such files are dropped (they can never be
 *    required either). Repo-authored cf-stubs are small and meant for workerd,
 *    so they are esbuild-transformed to CJS in place instead.
 *  - Dynamic import() does not work at all from CJS-typed modules (parent
 *    module URL is undefined). Webpack emits a.exports = import("pkg") for
 *    lazily-loaded ESM-only packages (@ai-sdk/code-mode, @ai-sdk/devtools,
 *    evlog/...). Each is pre-bundled here into ONE .cjs with esbuild and the
 *    specifier rewritten to Promise.resolve(require("./path.cjs")).
 *  - esbuild CJS conversion erases import.meta.url; packages feeding it to
 *    createRequire() at module scope crash. Pre-bundling pins it with
 *    --define to the file's deploy-root file:/// URL.
 *  - Dead-variant trimming: *.dev.js runtime twins, turbo runtimes behind
 *    if(false), next-devtools, experimental-react variants, react
 *    .development.js files with .production.js twins in closure are dropped
 *    (11.67 MiB). Each removal is justified by a reachable guard in the
 *    patched next-server source — see docs/cf-lazy-bundling.md.
 *  - Production carve: routes owned by the split workers (app/api, app/rpc,
 *    app/onboarding, app/.well-known) are excluded from this tree; those
 *    workers are separate builds deployed the stock way.
 *
 * Usage: node scripts/cf-stage-lazy.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(appDir, "../..");
const outputDir = path.join(appDir, ".open-next");
const fnDir = path.join(outputDir, "server-functions/default");
const pkgDir = path.join(fnDir, "apps/dashboard");
const lazyHandler = path.join(pkgDir, "handler.lazy.mjs");
const dotNext = path.join(pkgDir, ".next");
const tracedNm = path.join(fnDir, "node_modules");
const deployDir = path.join(outputDir, "lazy-deploy");

function esbuildDir() {
  const bunDir = path.join(repoRoot, "node_modules/.bun");
  const entries = fs
    .readdirSync(bunDir)
    .filter((d) => /^esbuild@/.test(d))
    .sort()
    .reverse();
  return path.join(bunDir, entries[0], "node_modules/esbuild");
}

const NODE_BUILTINS = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "inspector",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "string_decoder",
  "sys",
  "timers",
  "tls",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "worker_threads",
  "zlib",
]);

function isBuiltin(spec) {
  if (spec.startsWith("node:")) return true;
  return NODE_BUILTINS.has(spec.split("/")[0]);
}

function* walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) yield* walk(p);
    else if (ent.isFile()) yield p;
  }
}

// Files that are never require()d at runtime in the worker:
// - *_client-reference-manifest.js: inlined into handler.mjs by inlineLoadManifest
// - *.nft.json: build-time trace metadata only
// - *.rsc / *.html / *.meta / *.body: prerendered output served through the
//   incremental cache or inlined as strings in requirePage, never require()d
const SKIP_COPY = /(_client-reference-manifest\.js$|\.nft\.json$|\.js\.map$)/;

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else if (ent.isFile()) {
      if (SKIP_COPY.test(ent.name)) continue;
      fs.copyFileSync(s, d);
    }
  }
}

const REQUIRE_RE = /require\(["']([^"']+)["']\)/g;
const IMPORT_RE = /from\s+["']([^"']+)["']/g;

function findPkgEntry(pkgName) {
  const bunStore = path.join(tracedNm, ".bun");
  if (!fs.existsSync(bunStore)) return null;
  const entries = fs.readdirSync(bunStore);
  const prefix = pkgName.replace("/", "+") + "@";
  const entry = entries.find((e) => e.startsWith(prefix));
  if (!entry) return null;
  return {
    entry,
    pkgRoot: path.join(bunStore, entry, "node_modules", pkgName),
  };
}

// Resolve a require specifier using node's own resolution semantics, rooted at
// the requiring file's location in the ORIGINAL build output layout. The traced
// store is a real file tree and server-functions/default/node_modules sits
// exactly where node's upward walk expects it, so createRequire resolves
// everything node would - including directory package.json redirects like
// @swc/helpers. Returns "BUILTIN", null (unresolvable), or an absolute path.
import { createRequire } from "node:module";

const requireCache = new Map();
function requireFor(file) {
  const dir = path.dirname(file);
  let r = requireCache.get(dir);
  if (!r) {
    r = createRequire(path.join(dir, "probe.js"));
    requireCache.set(dir, r);
  }
  return r;
}

// workerd has no require(esm): when node resolution lands on an esm/ variant
// (via the module-sync export condition), prefer the parallel cjs/ file.
function preferCjsVariant(resolved) {
  if (!resolved.endsWith(".js") || !/[/\\]esm[/\\]/.test(resolved))
    return resolved;
  const cjsCandidate = resolved
    .replace(/[/\\]esm[/\\]/, "/cjs/")
    .replace(/\.js$/, ".cjs");
  if (fs.existsSync(cjsCandidate) && fs.statSync(cjsCandidate).isFile())
    return cjsCandidate;
  return resolved;
}

function resolveRequire(spec, fromFile) {
  if (spec.startsWith("cloudflare:")) return "BUILTIN";
  if (isBuiltin(spec)) return "BUILTIN";
  if (spec.startsWith("/")) return null;
  try {
    const resolved = requireFor(fromFile).resolve(spec);
    if (resolved.startsWith("node:") || isBuiltin(resolved)) return "BUILTIN";
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile())
      return preferCjsVariant(resolved);
    return null;
  } catch {
    // fall through to legacy directory-resolution below
  }
  // Legacy fallback: node skips directory package.json mains when the package
  // has an exports map, but packages like @swc/helpers rely on exactly that
  // pattern for deep requires emitted by swc-compiled code. Resolve manually.
  if (!spec.startsWith("./") && !spec.startsWith("../")) {
    const parts = spec.split("/");
    const pkgName = spec.startsWith("@")
      ? parts.slice(0, 2).join("/")
      : parts[0];
    const rest = spec.startsWith("@")
      ? parts.slice(2).join("/")
      : parts.slice(1).join("/");
    const found = findPkgEntry(pkgName);
    if (found) {
      const subDir = path.join(found.pkgRoot, rest);
      const pj = path.join(subDir, "package.json");
      if (fs.existsSync(pj)) {
        try {
          const main = JSON.parse(fs.readFileSync(pj, "utf8")).main;
          if (main) {
            const target = path.resolve(subDir, main);
            if (fs.existsSync(target) && fs.statSync(target).isFile())
              return target;
          }
        } catch {}
      }
      for (const cand of [
        subDir,
        subDir + ".js",
        subDir + ".cjs",
        path.join(subDir, "index.js"),
      ]) {
        if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
      }
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(lazyHandler)) {
    console.error("handler.lazy.mjs missing - run cf-lazy-bundle.mjs first");
    process.exit(1);
  }
  fs.rmSync(deployDir, { recursive: true, force: true });
  fs.mkdirSync(deployDir, { recursive: true });

  const deployPkg = path.join(
    deployDir,
    "server-functions/default/apps/dashboard"
  );
  fs.mkdirSync(deployPkg, { recursive: true });

  console.log("[stage] copying lazy handler + loader...");
  fs.copyFileSync(lazyHandler, path.join(deployPkg, "handler.mjs"));
  fs.copyFileSync(
    path.join(pkgDir, "page-loader.cjs"),
    path.join(deployPkg, "page-loader.cjs")
  );
  // Adapter-generated runtime support modules, referenced by patched
  // requires with build-time absolute paths (rewritten to deploy-root
  // absolutes by the rewrite pass).
  for (const support of [
    "cache.cjs",
    "composable-cache.cjs",
    "patchedAsyncStorage.cjs",
    "package.json",
  ]) {
    const s = path.join(pkgDir, support);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(deployPkg, support));
  }

  console.log("[stage] writing shim server-functions/default/handler.mjs ...");
  fs.writeFileSync(
    path.join(deployDir, "server-functions/default/handler.mjs"),
    'export { handler } from "./apps/dashboard/handler.mjs";\n'
  );

  console.log("[stage] copying .next tree...");
  copyDir(dotNext, path.join(deployPkg, ".next"));

  // Milestone A size relief: the uncompressed upload cap is 63.9 MiB and the
  // full tree exceeds it. These route subtrees are dropped from the preview
  // deploy only - they 500 if hit, everything else is unaffected because
  // pages lazy-load. Milestone B must replace this with proper chunk
  // reachability or per-route splitting.
  // Production-topology carve: these route groups run as separate split
  // workers in production (per open-next.config.ts functions config), so the
  // default worker never serves them. Excluded here both to match the real
  // shape and because the uncompressed cap requires it. On the preview they
  // will 500 - same as hitting the wrong worker in production.
  const MILESTONE_A_ROUTE_EXCLUSIONS = [
    path.join(deployPkg, ".next/server/app/onboarding"),
    path.join(deployPkg, ".next/server/app/api"),
    path.join(deployPkg, ".next/server/app/rpc"),
    path.join(deployPkg, ".next/server/app/.well-known"),
  ];
  for (const ex of MILESTONE_A_ROUTE_EXCLUSIONS) {
    if (fs.existsSync(ex)) {
      fs.rmSync(ex, { recursive: true, force: true });
      console.log(
        `[stage] excluded ${path.relative(deployPkg, ex)} (milestone A size relief)`
      );
    }
  }

  // --- closure trace ---------------------------------------------------------
  console.log("[stage] tracing runtime require closure...");
  // IMPORTANT: resolution must run against the ORIGINAL build output, where the
  // full traced node_modules exists - not the deploy copy.
  const serverRootSrc = path.join(dotNext, "server");
  const bareSpecs = new Set();
  for (const f of walk(serverRootSrc)) {
    if (!f.endsWith(".js")) continue;
    const src = fs.readFileSync(f, "utf8");
    for (const re of [REQUIRE_RE, IMPORT_RE]) {
      for (const m of src.matchAll(re)) {
        const s = m[1];
        if (
          !s.startsWith("./") &&
          !s.startsWith("../") &&
          !s.startsWith("/") &&
          !isBuiltin(s) &&
          !s.startsWith("cloudflare:")
        ) {
          bareSpecs.add(s);
        }
      }
    }
  }
  const visited = new Set();
  const queue = [];
  const unresolvedSpecs = new Set();
  for (const s of bareSpecs) {
    const r = resolveRequire(s, path.join(serverRootSrc, "x.js"));
    if (!r) {
      unresolvedSpecs.add(s);
      continue;
    }
    if (r === "BUILTIN") continue;
    queue.push(r);
  }
  // Seed with every file cf-lazy-bundle externalized out of the handler:
  // those are referenced by the handler at runtime but their require edges
  // are invisible to the .next/server scan above.
  const extManifest = path.join(pkgDir, "externalized-files.json");
  let extSeeded = 0;
  if (fs.existsSync(extManifest)) {
    for (const f of JSON.parse(fs.readFileSync(extManifest, "utf8"))) {
      if (fs.existsSync(f)) {
        queue.push(f);
        extSeeded++;
      }
    }
  }
  if (extSeeded > 0) {
    console.log(
      `[stage] seeded ${extSeeded} externalized handler files into closure trace`
    );
  }
  while (queue.length) {
    const file = queue.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    let src;
    try {
      src = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const re of [REQUIRE_RE, IMPORT_RE]) {
      for (const m of src.matchAll(re)) {
        const r = resolveRequire(m[1], file);
        if (r && r !== "BUILTIN" && !visited.has(r)) queue.push(r);
      }
    }
  }
  // Trim provably-dead variants the regex-based trace cannot eliminate:
  // dev/prod selection is runtime-conditional inside next-server, and in
  // production the dev branch is never evaluated. A *.dev.js file is dropped
  // only when its *.prod.js sibling is itself in the closure - proving the
  // variant pair pattern rather than a standalone file. next-devtools is
  // dev-only tooling.
  let trimmedBytes = 0;
  let trimmedCount = 0;
  for (const f of [...visited]) {
    const norm = f.split(path.sep).join("/");
    if (norm.includes("/compiled/next-devtools/")) {
      trimmedBytes += fs.statSync(f).size;
      trimmedCount++;
      visited.delete(f);
      continue;
    }
    if (
      norm.includes("/next@") &&
      /-turbo(-experimental)?\.runtime\.prod\.js$/.test(norm)
    ) {
      // In the production branch of next's runtime selection the turbo
      // variants sit behind a literal `if (false)` (verified in
      // route-modules/app-page/module.compiled.js for next 16.4.6):
      // webpack-built apps never load them.
      trimmedBytes += fs.statSync(f).size;
      trimmedCount++;
      visited.delete(f);
      continue;
    }
    if (
      norm.includes("/next@") &&
      /-experimental\.runtime\.prod\.js$/.test(norm)
    ) {
      // The experimental-react runtime variants are gated on
      // process.env.__NEXT_EXPERIMENTAL_REACT. This app uses stable react
      // (19.x, no experimental flags in required-server-files.json), so the
      // experimental branch is never taken.
      trimmedBytes += fs.statSync(f).size;
      trimmedCount++;
      visited.delete(f);
      continue;
    }
    if (norm.endsWith(".development.js")) {
      // The classic react-package pattern: index.js selects
      // .production.js vs .development.js on NODE_ENV. Production never
      // evaluates the development branch. Applies to react, react-dom,
      // scheduler and any package following the convention.
      const prodSibling =
        f.slice(0, -".development.js".length) + ".production.js";
      if (visited.has(prodSibling)) {
        trimmedBytes += fs.statSync(f).size;
        trimmedCount++;
        visited.delete(f);
        continue;
      }
    }
    if (norm.endsWith(".dev.js") && norm.includes("/next@")) {
      // Production never requires dev-runtime variants: the dev/prod branch
      // inside next-server is NODE_ENV-gated. Drop them whether or not the
      // prod sibling was traced.
      trimmedBytes += fs.statSync(f).size;
      trimmedCount++;
      visited.delete(f);
    }
  }
  if (trimmedCount > 0) {
    console.log(
      `[stage] trimmed ${trimmedCount} dev-variant files (${(trimmedBytes / 1024 / 1024).toFixed(2)} MiB) - NODE_ENV-gated dead branches`
    );
  }
  let closureBytes = 0;
  for (const f of visited) closureBytes += fs.statSync(f).size;
  console.log(
    `[stage] closure: ${visited.size} files, ${(closureBytes / 1024 / 1024).toFixed(2)} MiB`
  );

  // --- copy closure preserving .bun layout ------------------------------------
  // Files under package esm/ dirs are excluded: runtime resolution is CJS-only
  // (requires), which node's resolution already maps to the cjs/ variants via
  // redirect package.json mains - so no require ever points at an esm/ file.
  // They only entered the closure through scanning ESM `from` statements.
  // ESM-in-.js typed as CommonJS hard-fails workerd compilation at startup
  // validation (error code 10021) - this was the validation wall.
  const nmDeploy = path.join(
    deployDir,
    "server-functions/default/node_modules"
  );

  // Mirror files are keyed by their full repoRoot-relative path, which embeds
  // the location esbuild read them from. Match by tail instead: prefer the
  // ".bun/<entry>/node_modules/..." suffix, then "node_modules/<pkg>/...".
  let mirrorIndex = null;
  function findInMirror(mirrorDir, rel) {
    if (!fs.existsSync(mirrorDir)) return null;
    if (!mirrorIndex) {
      mirrorIndex = [];
      for (const f of walk(mirrorDir)) {
        mirrorIndex.push(f);
      }
    }
    const norm = rel.split(path.sep).join("/");
    const bunTail = norm.includes(".bun/")
      ? norm.slice(norm.indexOf(".bun/"))
      : norm;
    for (const cand of [norm, bunTail]) {
      const hit = mirrorIndex.find((m) =>
        m.split(path.sep).join("/").endsWith(cand)
      );
      if (hit) return hit;
    }
    return null;
  }

  // Map any node_modules file - from the traced .open-next store OR the repo
  // root store (file:-type stub deps like cf-stubs/undici resolve there) - to
  // its destination inside the deploy tree. Everything is anchored at the
  // ".bun/" tail when present so both store layouts converge on the same
  // upload path.
  function deployDestFor(f) {
    const norm = f.split(path.sep).join("/");
    const bunIdx = norm.indexOf("/node_modules/.bun/");
    if (bunIdx !== -1) {
      return path.join(
        nmDeploy,
        ...norm.slice(bunIdx + "/node_modules/".length).split("/")
      );
    }
    const nmIdx = norm.lastIndexOf("/node_modules/");
    if (nmIdx !== -1) {
      return path.join(
        nmDeploy,
        ...norm.slice(nmIdx + "/node_modules/".length).split("/")
      );
    }
    // Workspace-linked packages: the realpath lives outside node_modules
    // (e.g. packages/geo/dist/x.js for @kolaria/geo). Deploy them under their
    // package name so rewritten relative requires stay consistent.
    const ws = workspacePkgDeployPath(f);
    if (ws) return ws;
    return null;
  }

  const wsPkgCache = new Map();
  function workspacePkgDeployPath(f) {
    // walk up to the nearest package.json with a name; cache per directory
    let dir = path.dirname(f);
    for (let depth = 0; depth < 6; depth++) {
      if (wsPkgCache.has(dir)) {
        const hit = wsPkgCache.get(dir);
        if (!hit) return null;
        return path.join(
          nmDeploy,
          hit.name,
          ...path.relative(dir, f).split(path.sep)
        );
      }
      const pj = path.join(dir, "package.json");
      if (fs.existsSync(pj)) {
        try {
          const name = JSON.parse(fs.readFileSync(pj, "utf8")).name;
          if (
            name &&
            (dir.includes("/packages/") || dir.includes("\\packages\\"))
          ) {
            wsPkgCache.set(dir, { name });
            return path.join(
              nmDeploy,
              name,
              ...path.relative(dir, f).split(path.sep)
            );
          }
        } catch {}
        wsPkgCache.set(dir, null);
        return null;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return null;
  }

  // Prefer adapter-patched copies captured during cf-lazy-bundle: the lazy
  // module graph loads node_modules files directly, so it must get the same
  // workerd-compatible content esbuild inlined into handler.mjs (dynamic
  // instrumentation requires, fs access, etc. are all patched away there).
  const patchMirrorDir = path.join(pkgDir, "patched-files");
  let patchedUsed = 0;
  let esmSkipped = 0;
  for (const f of visited) {
    if (f.endsWith(".js") && /[/\\]esm[/\\]/.test(f)) {
      esmSkipped++;
      continue;
    }
    const rel = path.relative(tracedNm, f);
    const mapped = deployDestFor(f);
    const dest = mapped || path.join(nmDeploy, rel);
    if (!mapped) {
      console.log("[stage] WARN no deploy mapping for", f);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Mirror keys are repoRoot-relative paths of the files esbuild read
    // (which live inside .open-next's own node_modules). The reliable common
    // tail is everything from ".bun/" onward; for non-.bun files fall back
    // to the node_modules/<pkg>/... tail.
    const mirrored = findInMirror(patchMirrorDir, rel);
    if (mirrored) {
      fs.copyFileSync(mirrored, dest);
      patchedUsed++;
    } else {
      fs.copyFileSync(f, dest);
    }
  }
  console.log(
    `[stage] closure copied into deploy tree (${esmSkipped} esm/ files skipped, ${patchedUsed} patched mirror files used)`
  );

  const { transformSync: esTransformSync } = await import(
    pathToFileURL(path.join(esbuildDir(), "lib/main.js")).href
  );

  // Drop ESM-only .js files from the closure: typed CommonJS by the upload
  // rules, they can never compile (validation error 10021) and could never
  // satisfy a require() in workerd regardless. Their packages (effect v4 is
  // type:module) serve the carved split-group routes, not this worker.
  let esmDropped = 0;
  let esmDroppedBytes = 0;
  for (const f of walk(nmDeploy)) {
    if (!f.endsWith(".js")) continue;
    let srcText;
    try {
      srcText = fs.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    // Any top-level ESM statement makes the file invalid as CommonJS,
    // even if it also uses require() (transpiled dual files, or namespace
    // re-exports). No exemption: workerd compiles it as CJS either way.
    const esmMarkers = srcText.match(/^(?:export\s|export\{|import\s[^("'])/m);
    if (esmMarkers) {
      // Repo-authored cf-stubs are meant for workerd and are required by
      // webpack chunks (e.g. undici, ws in dashboard pages): convert them
      // to CJS in place instead of dropping.
      if (f.includes("cf-stubs")) {
        try {
          const outCjs = esTransformSync(srcText, {
            loader: "js",
            format: "cjs",
            target: "esnext",
          });
          fs.writeFileSync(f, outCjs.code);
          continue;
        } catch {}
      }
      esmDroppedBytes += fs.statSync(f).size;
      esmDropped++;
      fs.rmSync(f);
    }
  }
  if (esmDropped > 0) {
    console.log(
      `[stage] dropped ${esmDropped} ESM-only .js files (${(esmDroppedBytes / 1024 / 1024).toFixed(2)} MiB) - uncompilable as CommonJS`
    );
  }

  // --- rewrite bare specifiers in ALL uploaded CJS files -----------------------
  // For every uploaded .js/.cjs file (server tree + copied closure), rewrite
  // bare requires to explicit relative paths using the same resolution logic.
  // Dynamic bare imports: webpack leaves a.exports = import("pkg") for
  // lazily-loaded ESM-only packages (e.g. @ai-sdk/code-mode). workerd cannot
  // resolve the bare specifier nor compile the ESM files as CJS, so each such
  // package is pre-bundled here into ONE .cjs file (its whole graph resolved
  // at build time, node: builtins kept external) and the import() specifier
  // is rewritten to the explicit path in the rewrite pass below.
  const dynImportMap = new Map();
  {
    const DYNIMPORT_RE = /import\(\s*["']([^"'.\/][^"']*|@[^"']+)["']\s*\)/g;
    const dynSpecs = new Set();
    for (const f of walk(path.join(deployPkg, ".next/server"))) {
      if (!f.endsWith(".js")) continue;
      const s = fs.readFileSync(f, "utf8");
      for (const m of s.matchAll(DYNIMPORT_RE)) {
        const spec = m[1];
        if (
          !isBuiltin(spec) &&
          !spec.startsWith("cloudflare:") &&
          !spec.startsWith("node:")
        ) {
          dynSpecs.add(spec);
        }
      }
    }
    for (const spec of dynSpecs) {
      const entry = resolveRequire(
        spec,
        path.join(pkgDir, ".next/server/x.js")
      );
      if (!entry || entry === "BUILTIN" || !fs.existsSync(entry)) {
        console.log(`[stage] dynamic import unresolved: ${spec}`);
        continue;
      }
      const slug = spec.replace(/[@/]/g, "_");
      const outFile = path.join(nmDeploy, ".dynimport", slug + ".cjs");
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      try {
        esTransformSync; // ensure import happened
        const { buildSync } = await import(
          pathToFileURL(path.join(esbuildDir(), "lib/main.js")).href
        );
        // CJS conversion erases import.meta.url (esbuild emits an empty
        // object), and packages like @ai-sdk/code-mode feed it to
        // createRequire() at module scope - which then throws
        // ERR_INVALID_ARG_VALUE. Pin it to the file's deploy-root URL so
        // createRequire resolves exactly like anywhere else in the tree.
        const deployUrl =
          "file:///" +
          path.posix.join(...path.relative(deployDir, outFile).split(path.sep));
        buildSync({
          entryPoints: [entry],
          bundle: true,
          format: "cjs",
          platform: "node",
          target: "esnext",
          outfile: outFile,
          logLevel: "error",
          define: {
            "import.meta.url": JSON.stringify(deployUrl),
          },
        });
        dynImportMap.set(spec, outFile);
        console.log(
          `[stage] pre-bundled dynamic import ${spec} -> .dynimport/${slug}.cjs (${(fs.statSync(outFile).size / 1024).toFixed(0)} KiB)`
        );
      } catch (e) {
        console.log(
          `[stage] dynamic import bundle FAILED for ${spec}: ${(e.message || "").slice(0, 120)}`
        );
      }
    }
  }

  console.log("[stage] rewriting bare specifiers...");
  let totalChanged = 0;
  const allUnresolved = new Map();
  let files = 0;
  const rewriteTargets = [];
  for (const f of walk(path.join(deployPkg, ".next/server"))) {
    if (f.endsWith(".js")) rewriteTargets.push(f);
  }
  for (const f of walk(nmDeploy)) {
    if (f.endsWith(".js") || f.endsWith(".cjs") || f.endsWith(".mjs"))
      rewriteTargets.push(f);
  }
  for (const f of rewriteTargets) {
    files++;
    // Map the file back to its traced-store location for equivalent resolution.
    // Files in the server tree resolve specifiers against the traced store root;
    // files inside the copied closure resolve exactly like their originals.
    const inNm = f.startsWith(nmDeploy);
    // Resolution must run against original locations: closure files map into
    // the traced store; server tree files map into the original .next tree
    // (node's upward walk from there finds server-functions/default/node_modules).
    const resolutionBase = inNm
      ? path.join(tracedNm, path.relative(nmDeploy, f))
      : path.join(
          path.join(pkgDir, ".next"),
          path.relative(path.join(deployPkg, ".next"), f)
        );
    const rawSrc = fs.readFileSync(f, "utf8");
    // Closure files are native CommonJS: require exists in scope, so the
    // ESM-only __lazyLoad indirection is unnecessary and undefined here.
    // The emitted "./.next/server/..." specifiers are repointed by the
    // rewrite logic below like any other patch-emitted require.
    const src = inNm ? rawSrc.replaceAll("__lazyLoad(", "require(") : rawSrc;
    let changed = 0;
    const out = src.replace(REQUIRE_RE, (whole, spec) => {
      if (spec.startsWith("./") || spec.startsWith("../")) {
        // Patch-emitted handler-relative requires: the CF adapter's ast patches
        // write require("./.next/server/...") into next package sources assuming
        // they end up inside the flattened handler at apps/dashboard/. In the
        // lazy layout those files stay at their node_modules location, so the
        // same specifier must be repointed at the real .next tree.
        if (inNm && spec.startsWith("./.next/")) {
          const target = path.join(deployPkg, spec.slice("./".length));
          if (fs.existsSync(target)) {
            let rel = path.posix.join(
              ...path.relative(path.dirname(f), target).split(path.sep)
            );
            if (!rel.startsWith(".")) rel = "./" + rel;
            changed++;
            return `require(${JSON.stringify(rel)})`;
          }
        }
        // workerd does no extension/index resolution for relative requires:
        // require("./x") fails even when x.js exists. Append what node would
        // resolve so every relative require names an exact uploaded file.
        if (/\.(js|cjs|mjs|json)$/.test(spec)) return whole;
        const base = path.resolve(path.dirname(f), spec);
        for (const [cand, suffix] of [
          [base + ".js", ".js"],
          [base + ".cjs", ".cjs"],
          [base + ".mjs", ".mjs"],
          [path.join(base, "index.js"), "/index.js"],
          [path.join(base, "index.cjs"), "/index.cjs"],
        ]) {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            changed++;
            return `require(${JSON.stringify(spec + suffix)})`;
          }
        }
        return whole;
      }
      if (spec.startsWith("/")) {
        // Adapter ast patches emit absolute build-time paths into patched
        // sources (e.g. the instrumentation require). In the deploy tree the
        // same file lives under the upload root, which workerd exposes as
        // "/". Translate: everything after ".open-next/" keeps its shape.
        const marker = "/.open-next/";
        const idx = spec.indexOf(marker);
        if (idx !== -1) {
          const tail = spec.slice(idx + marker.length);
          const deployed = "/" + tail.split(path.sep).join("/");
          if (fs.existsSync(path.join(deployDir, tail))) {
            changed++;
            return `require(${JSON.stringify(deployed)})`;
          }
        }
        return whole;
      }
      if (spec.startsWith("cloudflare:")) return whole;
      if (isBuiltin(spec)) return whole;
      const r = resolveRequire(spec, resolutionBase);
      if (!r || r === "BUILTIN") {
        allUnresolved.set(spec, (allUnresolved.get(spec) || 0) + 1);
        return whole;
      }
      // path within the deploy tree
      const deployTarget = deployDestFor(r);
      if (!deployTarget || !fs.existsSync(deployTarget)) {
        allUnresolved.set(
          spec + " (outside closure)",
          (allUnresolved.get(spec) || 0) + 1
        );
        return whole;
      }
      let rel = path.posix.join(
        ...path.relative(path.dirname(f), deployTarget).split(path.sep)
      );
      if (!rel.startsWith(".")) rel = "./" + rel;
      changed++;
      return `require(${JSON.stringify(rel)})`;
    });
    let finalOut = out;
    if (dynImportMap.size > 0 && finalOut.includes("import(")) {
      finalOut = finalOut.replace(
        /import\(\s*["']([^"']+)["']\s*\)/g,
        (whole, spec) => {
          const target = dynImportMap.get(spec);
          if (!target) return whole;
          // workerd CJS dynamic import has no base URL for relative
          // resolution (import.meta.url is undefined), so use the
          // upload-root-absolute path: everything under the deploy tree is
          // exposed at "/" in the worker filesystem.
          let rel = path.posix.join(
            ...path.relative(path.dirname(f), target).split(path.sep)
          );
          if (!rel.startsWith(".")) rel = "./" + rel;
          changed++;
          return `Promise.resolve(require(${JSON.stringify(rel)}))`;
        }
      );
    }
    if (changed > 0 || finalOut !== src) fs.writeFileSync(f, finalOut);
    totalChanged += changed;
  }
  console.log(`[stage] rewrote ${totalChanged} requires across ${files} files`);
  if (allUnresolved.size > 0) {
    console.log("[stage] UNRESOLVED specifiers (left as-is):");
    for (const [u, n] of [...allUnresolved.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)) {
      console.log(`  ${u} (${n})`);
    }
  }

  // --- bundle the worker entry -------------------------------------------------
  console.log("[stage] bundling worker entry...");
  const { build } = await import(
    pathToFileURL(path.join(esbuildDir(), "lib/main.js")).href
  );
  try {
    await build({
      entryPoints: [path.join(outputDir, "worker.js")],
      bundle: true,
      outfile: path.join(deployDir, "worker-entry.mjs"),
      format: "esm",
      target: "esnext",
      minifyWhitespace: true,
      minifyIdentifiers: false,
      minifySyntax: true,
      legalComments: "none",
      conditions: ["workerd"],
      external: [
        "./server-functions/default/handler.mjs",
        "cloudflare:*",
        "node:*",
      ],
      platform: "node",
      alias: {
        "@cursor/sdk": path.join(appDir, "cf-stubs/cursor-sdk.js"),
        sharp: path.join(appDir, "cf-stubs/sharp.js"),
        "@resvg/resvg-js": path.join(appDir, "cf-stubs/resvg.js"),
        shiki: path.join(appDir, "cf-stubs/shiki.js"),
        "shiki/bundle/web": path.join(appDir, "cf-stubs/shiki.js"),
        "shiki/bundle/full": path.join(appDir, "cf-stubs/shiki.js"),
        "@shikijs/transformers": path.join(
          appDir,
          "cf-stubs/shikijs-transformers.js"
        ),
        "@shikijs/langs": path.join(appDir, "cf-stubs/shikijs-empty.js"),
        "@shikijs/themes": path.join(appDir, "cf-stubs/shikijs-empty.js"),
        "@shikijs/core": path.join(appDir, "cf-stubs/shiki.js"),
        "@shikijs/engine-oniguruma": path.join(
          appDir,
          "cf-stubs/shikijs-empty.js"
        ),
        "@shikijs/engine-javascript": path.join(
          appDir,
          "cf-stubs/shikijs-empty.js"
        ),
        prettier: path.join(appDir, "cf-stubs/prettier.js"),
      },
      define: { "process.env.NODE_ENV": '"production"' },
      logLevel: "warning",
    });
  } catch (e) {
    console.error("[stage] entry bundle failed:", e.message);
    process.exit(1);
  }

  let total = 0;
  let count = 0;
  for (const f of walk(deployDir)) {
    total += fs.statSync(f).size;
    count++;
  }
  console.log(
    `[stage] deploy tree: ${count} files, ${(total / 1024 / 1024).toFixed(1)} MiB uncompressed`
  );
  console.log("[stage] DONE");
}

main().catch((e) => {
  console.error("[stage] FAILED:", e);
  process.exit(1);
});
