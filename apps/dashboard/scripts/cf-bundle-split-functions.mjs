#!/usr/bin/env node
/**
 * CF adapter only esbuilds server-functions/default into handler.mjs.
 * Named OpenNext functions keep an unbundled index.mjs + traced node_modules,
 * which cannot run on workersd: Next's server does fs reads for .next
 * manifests (BUILD_ID, routes-manifest, ...) and workersd has no filesystem.
 *
 * This script bundles each named function through the REAL OpenNext
 * bundleServer pipeline (manifest inlining, require fixes, cache patches) by
 * temporarily moving the named dir into the `default` slot — every OpenNext
 * plugin hardcodes `server-functions/default`.
 *
 * Run under node (bun's builtinModules wrongly lists ws as builtin).
 * Requires CF_WORKER_SPLIT to match the build that produced .open-next.
 * Turbopack NFT trees also need absolute-path rewrite around the default-slot
 * swap (webpack builds typically do not).
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
process.chdir(appRoot);

const require_ = createRequire(import.meta.url);
// exports map does not expose ./package.json — resolve the main entry and
// strip at the /dist/ boundary to find the package root.
const cfEntry = require_.resolve("@opennextjs/cloudflare");
const cfPkgDir = cfEntry.slice(
  0,
  cfEntry.lastIndexOf(`${path.sep}dist${path.sep}`)
);
const cfDist = path.join(cfPkgDir, "dist");
const imp = (p) => import(url.pathToFileURL(path.join(cfDist, p)).href);

const { bundleServer } = await imp("cli/build/bundle-server.js");
const { compileConfig, getNormalizedOptions } = await imp(
  "cli/commands/utils/utils.js"
);

const serverFns = path.join(appRoot, ".open-next", "server-functions");
const defaultDir = path.join(serverFns, "default");
const holdDir = path.join(serverFns, ".default-hold");

/**
 * Turbopack embeds absolute requires under server-functions/<name>/...
 * After renaming <name> → default for bundleServer, those paths still say
 * <name> and esbuild fails. Rewrite them to the slot the tree currently
 * occupies. Webpack builds do not need this.
 */
function rewriteAbsoluteServerFnPaths(treeDir, fromName, toName) {
  const fromSeg = `/server-functions/${fromName}/`;
  const toSeg = `/server-functions/${toName}/`;
  if (fromSeg === toSeg) {
    return 0;
  }
  let files = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules") continue;
        walk(p);
        continue;
      }
      if (!/\.(js|mjs|cjs|json)$/.test(ent.name)) continue;
      let text;
      try {
        text = fs.readFileSync(p, "utf8");
      } catch {
        continue;
      }
      if (!text.includes(fromSeg)) continue;
      const next = text.split(fromSeg).join(toSeg);
      if (next !== text) {
        fs.writeFileSync(p, next);
        files += 1;
      }
    }
  };
  walk(treeDir);
  console.log(`rewrite abs paths ${fromName}->${toName}: files=${files}`);
  return files;
}

/**
 * bundleServer emits absolute `import()` literals under
 * `server-functions/default/` (the slot the function occupied during the
 * swap). After the swap-back those literals either point at the wrong tree
 * or at files the named function does not ship — wrangler then tries to
 * bundle the full default .next tree and fails on its CJS-only traces.
 * Rewrite the function name and redirect missing targets to a stub module;
 * the affected imports cover routes the named worker never serves.
 */
function fixupSplitSpecifiers(name) {
  const handler = path.join(serverFns, name, "apps/dashboard/handler.mjs");
  const stub = path.join(appRoot, "cf-stubs", "empty-module.js");
  if (!fs.existsSync(stub)) {
    fs.writeFileSync(stub, "export default {};\n");
  }
  const code = fs.readFileSync(handler, "utf8");
  let rewritten = 0;
  let stubbed = 0;
  const newCode = code.replace(
    /(["'`])([^"'`]*server-functions\/)([a-z]+)(\/[^"'`]*)\1/g,
    (full, q, prefix, fn, rest) => {
      if (fn === name) {
        return full;
      }
      const candidate = path.join(serverFns, name, rest.slice(1));
      if (fs.existsSync(candidate)) {
        rewritten += 1;
        return `${q}${prefix}${name}${rest}${q}`;
      }
      stubbed += 1;
      return `${q}${stub}${q}`;
    }
  );
  if (newCode !== code) {
    fs.writeFileSync(handler, newCode);
  }
  console.log(
    `fixup ${name}: ${rewritten} specifiers rewritten, ${stubbed} stubbed`
  );
}

const NAMES = ["rpc", "chat", "workflows", "onboarding", "api"];

if (!fs.existsSync(defaultDir)) {
  console.error(
    "Missing .open-next/server-functions/default. Run cf-build first."
  );
  process.exit(1);
}

const { config, buildDir } = await compileConfig(undefined);
const options = getNormalizedOptions(config, buildDir);
// Same as OpenNext's build(): keep code readable for string patches; wrangler
// applies --minify at deploy time.
options.minify = false;
const projectOpts = { minify: true, skipNextBuild: true, debug: false };

let ok = 0;
for (const name of NAMES) {
  const fnDir = path.join(serverFns, name);
  if (!fs.existsSync(fnDir)) {
    console.warn(`skip ${name}: directory missing`);
    continue;
  }
  const done = path.join(fnDir, "apps/dashboard/handler.mjs");
  if (fs.existsSync(done) && fs.statSync(done).size > 1024) {
    console.log(
      `skip ${name}: handler.mjs already present (${fs.statSync(done).size} bytes)`
    );
    fixupSplitSpecifiers(name);
    ok += 1;
    continue;
  }

  console.log(`bundling ${name} via OpenNext pipeline...`);
  fs.renameSync(defaultDir, holdDir);
  fs.renameSync(fnDir, defaultDir);
  // Turbopack NFT embeds absolute .../server-functions/<name>/... requires.
  // After the rename those strings still say <name>; rewrite to the current slot.
  rewriteAbsoluteServerFnPaths(defaultDir, name, "default");
  try {
    await bundleServer(options, projectOpts);
  } finally {
    // Paths inside the tree still say default; rewrite before rename so the
    // leftover unbundled tree matches its final directory name.
    rewriteAbsoluteServerFnPaths(defaultDir, "default", name);
    fs.renameSync(defaultDir, fnDir);
    fs.renameSync(holdDir, defaultDir);
  }
  const out = path.join(fnDir, "apps/dashboard/handler.mjs");
  if (!fs.existsSync(out)) {
    console.error(`bundle failed for ${name}: no handler.mjs produced`);
    continue;
  }
  const raw = fs.statSync(out).size;
  console.log(
    `bundled ${name}: raw_MiB=${(raw / 1048576).toFixed(2)} -> ${path.relative(appRoot, out)}`
  );
  fixupSplitSpecifiers(name);
  ok += 1;
}

console.log(`cf-bundle-split-functions: ok=${ok}`);
if (ok === 0) {
  process.exit(1);
}
