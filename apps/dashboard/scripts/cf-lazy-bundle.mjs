/**
 * cf-lazy-bundle.mjs
 *
 * Custom lazy bundling for the OpenNext Cloudflare server handler.
 *
 * FORK-LEVEL DEVIATION FROM STOCK OPENNEXT — read before modifying.
 * Stock @opennextjs/cloudflare bundleServer() inlines EVERY route/page file
 * and the full node_modules require closure into one flattened handler.mjs
 * (65.9 MiB for this app). Because workerd compiles every uploaded module at
 * startup and this app's traffic shows near-zero isolate reuse, every request
 * paid 1-2s of CPU parsing dead code. Measured baseline medians:
 * /icon0.svg ~1000-1100ms, /reset-password ~1400ms, /login ~1600-1900ms.
 *
 * What this script does differently from stock, exactly:
 *  1. Replicates the adapter's bundleServer() esbuild invocation verbatim
 *     (same plugin factories imported by absolute path from the .bun store),
 *     but replaces the inlineDynamicRequires patch with a lazy variant:
 *     requirePage()/NodeModuleLoader.load() chains emit runtime
 *     __lazyLoad("./.next/server/<file>") calls instead of inlined source.
 *  2. Two passes. Pass 1 runs the full traversal with nothing externalized so
 *     the patch mirror (below) sees every file esbuild processes; its output
 *     is discarded. Pass 2 enables externalize-closure: the `next` package's
 *     runtime files stay external CJS modules instead of being inlined.
 *     Externalization is scoped to `next` only — adapter framework deps
 *     (effect v4 is ESM-only and cannot compile as CJS in workerd) must stay
 *     inline in the handler where esbuild can process them.
 *  3. Patch mirror: a catchall ContentUpdater registration (registered last,
 *     so it observes fully patched contents) writes the post-patch content of
 *     every esbuild-processed file to patched-files/. cf-stage-lazy.mjs copies
 *     these patched copies into the deploy tree, so the lazy tree gets the
 *     adapter's workerd-compatibility patches instead of the broken originals.
 *     This also unifies next-runtime module state: handler-inline and closure
 *     copies are the same patched source (stock duplication was a latent
 *     correctness bug — two copies of module-scoped singletons).
 *
 * Result: handler.mjs 4.4 MiB -> 0.13 MiB; cold CPU per route drops 5-10x,
 * warm CPU 40-100x. Full measurements: see docs/cf-lazy-bundling.md.
 *
 * Usage: node scripts/cf-lazy-bundle.mjs
 *   Run AFTER `opennextjs-cloudflare build` has produced .open-next/.
 *   Produces .open-next/server-functions/default/apps/dashboard/handler.lazy.mjs
 */
import fs from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, ".."); // apps/dashboard
const repoRoot = path.resolve(appDir, "../..");

function esbuildDir() {
  const bunDir = path.join(repoRoot, "node_modules/.bun");
  const entries = fs
    .readdirSync(bunDir)
    .filter((d) => /^esbuild@/.test(d))
    .sort()
    .reverse();
  return path.join(bunDir, entries[0], "node_modules/esbuild");
}
const { build } = await import(
  pathToFileURL(path.join(esbuildDir(), "lib/main.js")).href
);

function cfPkgDir() {
  const bunDir = path.join(repoRoot, "node_modules/.bun");
  const entry = fs
    .readdirSync(bunDir)
    .find((d) => d.startsWith("@opennextjs+cloudflare@"));
  return path.join(bunDir, entry, "node_modules/@opennextjs/cloudflare");
}
function awsPkgDir() {
  const bunDir = path.join(repoRoot, "node_modules/.bun");
  const entry = fs
    .readdirSync(bunDir)
    .find((d) => d.startsWith("@opennextjs+aws@"));
  return path.join(bunDir, entry, "node_modules/@opennextjs/aws");
}

const cfDist = path.join(cfPkgDir(), "dist");

async function imp(rel) {
  return import(pathToFileURL(path.join(cfDist, rel)).href);
}

const { normalizePath } = await imp("cli/utils/normalize-path.js");
const { needsExperimentalReact } = await imp(
  "cli/build/utils/needs-experimental-react.js"
);
const { inlineFindDir } = await imp("cli/build/patches/plugins/find-dir.js");
const { patchInstrumentation } = await imp(
  "cli/build/patches/plugins/instrumentation.js"
);
const { inlineLoadManifest } = await imp(
  "cli/build/patches/plugins/load-manifest.js"
);
const { patchNextServer } = await imp(
  "cli/build/patches/plugins/next-server.js"
);
const { patchResolveCache, patchSetWorkingDirectory } = await imp(
  "cli/build/patches/plugins/open-next.js"
);
const { handleOptionalDependencies } = await imp(
  "cli/build/patches/plugins/optional-deps.js"
);
const { patchPagesRouterContext } = await imp(
  "cli/build/patches/plugins/pages-router-context.js"
);
const { patchDepdDeprecations } = await imp(
  "cli/build/patches/plugins/patch-depd-deprecations.js"
);
const { fixRequire } = await imp("cli/build/patches/plugins/require.js");
const { shimRequireHook } = await imp(
  "cli/build/patches/plugins/require-hook.js"
);
const { resolvePackages } = await imp(
  "cli/build/patches/plugins/resolve-packages.js"
);
const { patchRouteModules } = await imp(
  "cli/build/patches/plugins/route-module.js"
);
const { shimReact } = await imp("cli/build/patches/plugins/shim-react.js");
const { setWranglerExternal } = await imp(
  "cli/build/patches/plugins/wrangler-external.js"
);
const { patchRequireHelper } = await imp("cli/build/bundle-server.js");

const awsDist = path.join(awsPkgDir(), "dist");
async function impAws(rel) {
  return import(pathToFileURL(path.join(awsDist, rel)).href);
}
const { ContentUpdater } = await impAws("plugins/content-updater.js");
const { patchCode } = await impAws("build/patch/astCodePatcher.js");

const optionalDependencies = [
  "caniuse-lite",
  "critters",
  "jimp",
  "probe-image-size",
  "react-dom/server.edge",
];

const outputDir = path.join(appDir, ".open-next");
const dotNextPath = path.join(
  outputDir,
  "server-functions/default/apps/dashboard/.next"
);
const serverFiles = path.join(dotNextPath, "required-server-files.json");
const nextConfig = JSON.parse(fs.readFileSync(serverFiles, "utf-8")).config;
const serverDir = path.join(dotNextPath, "server");

const nextVersion = JSON.parse(
  fs.readFileSync(path.join(appDir, "node_modules/next/package.json"), "utf-8")
).version;

const buildOpts = {
  appPath: appDir,
  appBuildOutputPath: appDir,
  outputDir,
  monorepoRoot: repoRoot,
  debug: false,
  nextVersion,
  config: {},
};

async function getAppPathsManifests() {
  try {
    return Object.values(
      JSON.parse(
        await readFile(path.join(serverDir, "app-paths-manifest.json"), "utf-8")
      )
    );
  } catch {
    return [];
  }
}
async function getPagesManifests() {
  try {
    return Object.values(
      JSON.parse(
        await readFile(path.join(serverDir, "pages-manifest.json"), "utf-8")
      )
    );
  } catch {
    return [];
  }
}

// Page modules are loaded through __lazyLoad, a function implemented by the
// generated page-loader.cjs (a CommonJS module uploaded next to handler.mjs).
// workerd provides no require() inside ESM modules, but require works natively
// inside CommonJS modules - so the lazy boundary must live in a CJS module.
// The emitted path is relative to handler.mjs/.next location, which is also
// where loader.cjs sits, so the loader can require it directly.
function lazyGetRequires(idVariable, files) {
  const sorted = [...files].sort((a, b) => b.length - a.length);
  return sorted
    .map(
      (file) => `
    if (${idVariable}.replaceAll(${JSON.stringify(path.sep)}, ${JSON.stringify(path.posix.sep)}).endsWith(${JSON.stringify(normalizePath(file))})) {
      return __lazyLoad(${JSON.stringify("./.next/server/" + normalizePath(file))});
    }`
    )
    .join("\n");
}

async function lazyNodeModuleLoaderRule() {
  const manifests = await getPagesManifests();
  const files = manifests.filter((f) => f.endsWith(".js"));
  return `
rule:
  kind: method_definition
  all:
    - has:
        field: name
        regex: ^load$
    - has:
        field: parameters
        has:
          kind: required_parameter
          pattern: $ID
  inside:
    stopBy:
      kind: class_declaration
    kind: class_declaration
    has:
      field: name
      regex: ^NodeModuleLoader$
fix: |
  async load($ID) {
    ${lazyGetRequires("$ID", files)}
  }`;
}

async function lazyRequirePageRule() {
  const pagesManifests = await getPagesManifests();
  const appPathsManifests = await getAppPathsManifests();
  const manifests = pagesManifests.concat(appPathsManifests);
  const htmlFiles = manifests
    .filter((f) => f.endsWith(".html"))
    .sort((a, b) => b.length - a.length);
  const jsFiles = manifests.filter((f) => f.endsWith(".js"));
  return {
    rule: {
      pattern: `
function requirePage($PAGE, $DIST_DIR, $IS_APP_PATH) {
  const $_ = getPagePath($$$ARGS);
  $$$_BODY
}`,
    },
    fix: `
function requirePage($PAGE, $DIST_DIR, $IS_APP_PATH) {
  const pagePath = getPagePath($$$ARGS).replaceAll(${JSON.stringify(path.sep)}, ${JSON.stringify(path.posix.sep)});

  // html
  ${(
    await Promise.all(
      htmlFiles.map(
        async (
          file
        ) => `if (pagePath.endsWith(${JSON.stringify(normalizePath(file))})) {
    return ${JSON.stringify(await readFile(path.join(serverDir, file), "utf-8"))};
  }`
      )
    )
  ).join("\n")}
  // js
    process.env.__NEXT_PRIVATE_RUNTIME_TYPE = $IS_APP_PATH ? "app" : "pages";
  try {
    ${lazyGetRequires("pagePath", jsFiles)}
  }
  finally {
    process.env.__NEXT_PRIVATE_RUNTIME_TYPE = "";
  }
}`,
  };
}

const packagePath = "apps/dashboard";
const outputPath = path.join(outputDir, "server-functions/default");
const openNextServer = path.join(outputPath, packagePath, "index.mjs");
const handlerOut = path.join(outputPath, packagePath, "handler.lazy.mjs");

// esbuild plugin: externalize node_modules resolutions into the uploaded
// closure. Both ESM static imports of CJS and CJS requires of externals are
// proven to work in workerd, so no shim is needed: the emitted specifier is a
// handler-relative path into server-functions/default/node_modules, which the
// banner createRequire (CJS inputs) or native ESM resolution (ESM inputs)
// resolves against the deploy tree. The exact set of externalized files is
// written to externalized-files.json so staging can guarantee their presence
// in the closure.
const externalizedFiles = new Set();

// Aliased modules resolve to adapter shims that must stay inlined (they are
// not part of the node_modules closure).
const ALIASED_SPECS = new Set([
  "next/dist/compiled/@vercel/og/index.edge.js",
  "next/dist/compiled/node-fetch",
  "next/dist/compiled/ws",
  "next/dist/compiled/@ampproject/toolbox-optimizer",
  "next/dist/compiled/edge-runtime",
]);

const externalizeState = { enabled: false };

function externalizeClosure() {
  return {
    name: "externalize-closure",
    setup(buildApi) {
      buildApi.onResolve({ filter: /.*/ }, async (args) => {
        if (!externalizeState.enabled) return undefined;
        if (!args.path) return undefined;
        if (args.pluginData && args.pluginData.skipExternalize)
          return undefined;
        const spec = args.path.replaceAll("\\", "/");
        if (spec.startsWith("./") || spec.startsWith("../")) {
          // relative imports inside node_modules files are resolved by the
          // importer logic below only when the importer itself is external;
          // esbuild still resolves them against the real fs, so handle the
          // same way as bare specifiers.
        }
        if (spec.startsWith("./.next/") || spec.includes("/.next/server/")) {
          return undefined; // lazy-externals owns the server tree
        }
        if (spec.startsWith("cloudflare:") || spec.startsWith("node:")) {
          return undefined;
        }
        if (ALIASES_HAS(spec)) return undefined;
        // Resolve with esbuild default resolution, then decide.
        let resolved;
        try {
          const r = await buildApi.resolve(args.path, {
            importer: args.importer,
            kind: args.kind,
            resolveDir: args.resolveDir,
            pluginData: { skipExternalize: true },
          });
          if (r.errors && r.errors.length > 0) {
            if (process.env.LAZY_DEBUG)
              console.log(
                "[ext] resolve-errors:",
                spec.slice(0, 80),
                r.errors[0].text?.slice(0, 80)
              );
            return undefined;
          }
          resolved = r.path;
        } catch {
          return undefined;
        }
        if (!resolved) {
          if (process.env.LAZY_DEBUG)
            console.log(
              "[ext] no-resolve:",
              spec.slice(0, 80),
              "importer:",
              (args.importer || "").slice(-60)
            );
          return undefined;
        }
        const norm = resolved.replaceAll("\\", "/");
        if (!norm.includes("/node_modules/")) {
          if (process.env.LAZY_DEBUG)
            console.log(
              "[ext] not-nm:",
              spec.slice(0, 60),
              "->",
              norm.slice(-80)
            );
          return undefined;
        }
        if (
          norm.includes("/.open-next/") &&
          norm.includes("cloudflare-templates")
        ) {
          return undefined; // adapter glue stays inlined
        }
        // Find the node_modules root that anchors the deploy path. The .bun
        // store layout is preserved in the upload: everything from ".bun/"
        // (or the plain "node_modules/" tail for non-store packages) onward.
        // deploy root for node_modules files:
        //   server-functions/default/node_modules/<tail>
        // handler lives at server-functions/default/apps/dashboard/handler.mjs
        // so the emitted specifier is ../../node_modules/<tail> with
        // posix separators.
        // Scope restriction: only next/dist is externalized. The size win and
        // the singleton unification both live there. The adapter framework
        // deps (effect is ESM-only, zod dual) cannot be require()d by workerd
        // as CJS, and dragging their whole packages into the upload costs far
        // more than their tree-shaken inlined weight.
        if (!norm.includes("/next@") && !norm.includes("/node_modules/next/")) {
          return undefined;
        }
        const tail = deployTail(norm);
        if (!tail) return undefined;
        externalizedFiles.add(norm);
        return { path: "../../node_modules/" + tail, external: true };
      });
    },
  };
}

function ALIASES_HAS(spec) {
  if (ALIASED_SPECS.has(spec)) return true;
  // subpath imports of aliased compiled packages, e.g. next/dist/compiled/ws/index.js
  for (const a of ALIASED_SPECS) {
    if (spec === a || spec.startsWith(a + "/")) return true;
  }
  return false;
}

// Map a resolved fs path to its deploy-tree tail under
// server-functions/default/node_modules. Preserves the .bun store layout.
function deployTail(norm) {
  const bunIdx = norm.indexOf("/node_modules/.bun/");
  if (bunIdx !== -1) {
    return norm.slice(bunIdx + "/node_modules/".length);
  }
  // plain node_modules layout: keep everything after the LAST node_modules/
  const idx = norm.lastIndexOf("/node_modules/");
  if (idx !== -1) {
    return norm.slice(idx + "/node_modules/".length);
  }
  return null;
}

// esbuild plugin: mark anything inside the .next/server tree as external and
// rewrite the path relative to the handler output location.
function lazyExternals() {
  return {
    name: "lazy-externals",
    setup(buildApi) {
      buildApi.onResolve({ filter: /.*/ }, (args) => {
        if (!args.path) return undefined;
        const normalized = args.path.replaceAll("\\", "/");
        // Match both absolute paths into the .next/server tree and the
        // relative "./.next/server/..." specifiers we emitted in lazyGetRequires.
        if (normalized.startsWith("./.next/server/")) {
          return { path: normalized, external: true };
        }
        if (normalized.includes("/.next/server/")) {
          const idx = normalized.indexOf("/.next/server/");
          const tail = normalized.slice(idx + "/.next/server/".length);
          return { path: "./.next/server/" + tail, external: true };
        }
        return undefined;
      });
    },
  };
}

async function main() {
  console.log("[lazy-bundle] setting up content updater...");
  const updater = new ContentUpdater(buildOpts);

  updater.updateContent("inline-node-module-loader", [
    {
      filter: /module-loader\/node-module-loader\.js$/,
      contentFilter: /class NodeModuleLoader {/,
      callback: async ({ contents }) =>
        patchCode(contents, await lazyNodeModuleLoaderRule()),
    },
  ]);
  updater.updateContent("inline-require-page", [
    {
      filter: /next\/dist\/server\/require\.js$/,
      contentFilter: /function requirePage\(/,
      callback: async ({ contents }) =>
        patchCode(contents, await lazyRequirePageRule()),
    },
  ]);

  // Build plugin instances first so their updater registrations land in the
  // map before the capture pass below.
  const cfPlugins = [
    shimRequireHook(buildOpts),
    shimReact(buildOpts),
    lazyExternals(),
    externalizeClosure(),
    setWranglerExternal(),
    fixRequire(updater),
    handleOptionalDependencies(optionalDependencies),
    patchInstrumentation(updater, buildOpts),
    patchPagesRouterContext(buildOpts),
    inlineFindDir(updater, buildOpts),
    inlineLoadManifest(updater, buildOpts),
    patchNextServer(updater, buildOpts),
    patchRouteModules(updater, buildOpts),
    patchDepdDeprecations(updater),
    patchResolveCache(updater, buildOpts),
    patchSetWorkingDirectory(updater, buildOpts),
    resolvePackages(buildOpts),
  ];

  // Capture pass: the lazy tree loads node_modules files directly at runtime,
  // but the adapter correctness patches (instrumentation, load-manifest, ...)
  // only exist inside the bundle otherwise. Mirror the post-patch content of
  // every patched file so staging can upload the workerd-compatible versions.
  // Registered last so it observes fully-patched contents.
  const patchMirrorDir = path.join(outputPath, packagePath, "patched-files");
  fs.rmSync(patchMirrorDir, { recursive: true, force: true });
  updater.updateContent("zz-capture-patched", [
    {
      filter: /\.(js|mjs|cjs)$/,
      callback: async ({ contents, path: filePath }) => {
        try {
          const rel = path.relative(repoRoot, filePath);
          if (!rel.startsWith("..")) {
            const dest = path.join(patchMirrorDir, rel);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, contents);
          }
        } catch {}
        return contents;
      },
    },
  ]);

  // Two-pass build. Pass 1 runs without externalization so esbuild traverses
  // the entire module graph: this is what populates the patched-files mirror,
  // because the capture updater only sees files esbuild actually reads. Its
  // output is discarded. Pass 2 enables externalize-closure: node_modules
  // imports become handler-relative external specifiers into the uploaded
  // closure, so the handler shrinks to the adapter glue and - critically -
  // the next runtime modules are shared singletons between the handler chain
  // and lazy page execution instead of divergent duplicated copies.
  async function runBuild(outfile) {
    return build({
      entryPoints: [openNextServer],
      bundle: true,
      outfile,
      format: "esm",
      target: "esnext",
      minifyWhitespace: true,
      minifyIdentifiers: false,
      minifySyntax: true,
      legalComments: "none",
      metafile: true,
      conditions: ["workerd"],
      plugins: [...cfPlugins, updater.plugin],
      external: [
        "./middleware/handler.mjs",
        "cloudflare:*",
        "./page-loader.cjs",
      ],
      alias: {
        "next/dist/compiled/@vercel/og/index.edge.js": path.join(
          outputDir,
          "cloudflare-templates/shims/throw.js"
        ),
        "next/dist/compiled/node-fetch": path.join(
          outputDir,
          "cloudflare-templates/shims/fetch.js"
        ),
        "next/dist/compiled/ws": path.join(
          outputDir,
          "cloudflare-templates/shims/empty.js"
        ),
        "next/dist/compiled/@ampproject/toolbox-optimizer": path.join(
          outputDir,
          "cloudflare-templates/shims/throw.js"
        ),
        "next/dist/compiled/edge-runtime": path.join(
          outputDir,
          "cloudflare-templates/shims/empty.js"
        ),
        "@next/env": path.join(outputDir, "cloudflare-templates/shims/env.js"),
      },
      define: {
        "process.env.__NEXT_PRIVATE_STANDALONE_CONFIG": JSON.stringify(
          JSON.stringify(nextConfig)
        ),
        __dirname: '""',
        __non_webpack_require__: "require",
        "process.env.NEXT_RUNTIME": '"nodejs"',
        "process.env.NODE_ENV": '"production"',
        "process.env.__NEXT_EXPERIMENTAL_REACT": `${needsExperimentalReact(nextConfig)}`,
        "process.env.__NEXT_TRUST_HOST_HEADER": "true",
      },
      banner: {
        // workerd has no require() in ESM module scope and import.meta.url is
        // undefined, but createRequire() with an explicit file URL works and
        // resolves relative to that URL's directory. The path mirrors the upload
        // layout so relative requires land correctly. This also becomes the
        // require picked up by esbuild's __require interop (typeof require check)
        // after patchRequireHelper rewrites bare require calls.
        js: 'import {setInterval, clearInterval, setTimeout, clearTimeout} from "node:timers";\nimport {createRequire as __crReq} from "node:module";\nimport __lazyLoad from "./page-loader.cjs";\nconst require = __crReq("file:///server-functions/default/apps/dashboard/handler.mjs");',
      },
      platform: "node",
    });
  }

  console.log("[lazy-bundle] pass 1: full traversal for patch capture...");
  externalizeState.enabled = false;
  await runBuild(path.join(outputPath, packagePath, "handler.pass1.mjs"));
  fs.rmSync(path.join(outputPath, packagePath, "handler.pass1.mjs"), {
    force: true,
  });

  console.log("[lazy-bundle] pass 2: externalized emission build...");
  externalizeState.enabled = true;
  externalizedFiles.clear();
  const result = await runBuild(handlerOut);

  fs.writeFileSync(
    handlerOut + ".meta.json",
    JSON.stringify(result.metafile, null, 2)
  );

  const code = await readFile(handlerOut, "utf8");
  await writeFile(handlerOut, patchRequireHelper(code));

  // Generate page-loader.cjs: a CommonJS module whose require() calls run in
  // workerd's native CJS module scope. Each require is behind an exact-path
  // branch so only the requested page module (and its webpack chunk closure)
  // is ever evaluated.
  const pagesManifests = await getPagesManifests();
  const appPathsManifests = await getAppPathsManifests();
  const loaderFiles = pagesManifests
    .concat(appPathsManifests)
    .filter((f) => f.endsWith(".js"));
  const branches = loaderFiles
    .map((file) => {
      const rel = "./.next/server/" + normalizePath(file);
      return `  if (name === ${JSON.stringify(rel)}) return require(${JSON.stringify(rel)});`;
    })
    .join("\n");
  const loaderSrc = `"use strict";
// Generated by cf-lazy-bundle.mjs. Synchronous lazy page loader: workerd only
// supports require() inside CommonJS modules, so the page boundary lives here.
module.exports = function __lazyLoad(name) {
${branches}
  throw new Error("lazy-load: unknown page module " + name);
};
`;
  fs.writeFileSync(
    path.join(outputPath, packagePath, "page-loader.cjs"),
    loaderSrc
  );

  const size = fs.statSync(handlerOut).size;
  console.log(
    `[lazy-bundle] handler.lazy.mjs written: ${(size / 1024 / 1024).toFixed(2)} MiB`
  );
  console.log(
    `[lazy-bundle] page-loader.cjs written with ${loaderFiles.length} page branches`
  );
  const manifestPath = path.join(
    outputPath,
    packagePath,
    "externalized-files.json"
  );
  fs.writeFileSync(
    manifestPath,
    JSON.stringify([...externalizedFiles].sort(), null, 2)
  );
  console.log(
    `[lazy-bundle] externalized ${externalizedFiles.size} node_modules files -> externalized-files.json`
  );
  console.log("[lazy-bundle] DONE");
}

main().catch((e) => {
  console.error("[lazy-bundle] FAILED:", e);
  process.exit(1);
});
