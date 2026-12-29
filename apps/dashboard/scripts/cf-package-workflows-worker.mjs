#!/usr/bin/env bun
/**
 * After OpenNext CF build with CF_WORKFLOWS_WORKER=1, emit a Worker entrypoint
 * for the named `workflows` function. OpenNext writes server-functions/workflows
 * but worker.js only imports default; wrangler needs a dedicated entry.
 *
 * After cf-bundle-split-functions.mjs runs OpenNext bundleServer against the
 * workflows tree, prefer handler.mjs; fall back to index.mjs. No Bun packaging
 * of the function body (Workers runtime 1101). `patchResolveCache` remains as
 * a safety net if only unbundled index.mjs exists.
 *
 * Usage (from apps/dashboard):
 *   bun run cf-workflows-package
 *   # = node cf-bundle-split-functions.mjs && bun cf-package-workflows-worker.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const openNext = path.join(appRoot, ".open-next");
const serverFns = path.join(openNext, "server-functions");
const outDir = path.join(openNext, "split-workers");
const NAME = "workflows";

/**
 * Mirror OpenNext CF `patchResolveCache` (bundle-server → open-next.js).
 * Unbundled named `index.mjs` still has:
 *   var cacheHandlerPath = __require.resolve("./cache.cjs");
 * CF `require` / esbuild `__require` has no `.resolve` → TypeError
 * (`Czt.resolve is not a function` under wrangler minify). Empty the paths;
 * OpenNext CF does the same for default before esbuild.
 */
function patchResolveCache(source) {
  let next = source;
  next = next.replace(
    /var cacheHandlerPath = __require\.resolve\("\.\/cache\.cjs"\);/g,
    'var cacheHandlerPath = "";'
  );
  next = next.replace(
    /var composableCacheHandlerPath = __require\.resolve\("\.\/composable-cache\.cjs"\);/g,
    'var composableCacheHandlerPath = "";'
  );
  // Also cover already-rewritten identity helpers from earlier packager runs.
  next = next.replace(
    /var cacheHandlerPath = __kolariaResolve\("\.\/cache\.cjs"\);/g,
    'var cacheHandlerPath = "";'
  );
  next = next.replace(
    /var composableCacheHandlerPath = __kolariaResolve\("\.\/composable-cache\.cjs"\);/g,
    'var composableCacheHandlerPath = "";'
  );
  if (next.includes("var __kolariaResolve=")) {
    next = next.replace(
      /^var __kolariaResolve=function\(id\)\{return id;\};\n?/,
      ""
    );
  }
  return next;
}

function patchNamedFunctionRequires(fnDir) {
  const targets = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules") continue;
        walk(p);
      } else if (ent.name === "index.mjs" || ent.name === "handler.mjs") {
        targets.push(p);
      }
    }
  };
  walk(fnDir);
  for (const file of targets) {
    const before = fs.readFileSync(file, "utf8");
    const after = patchResolveCache(before);
    if (after !== before) {
      fs.writeFileSync(file, after);
      console.log(`patched resolve-cache in ${path.relative(appRoot, file)}`);
    }
  }
}

function resolveEntry(name) {
  const fnDir = path.join(serverFns, name);
  const handler = path.join(fnDir, "handler.mjs");
  const index = path.join(fnDir, "index.mjs");
  if (fs.existsSync(handler)) {
    return `../server-functions/${name}/handler.mjs`;
  }
  if (fs.existsSync(index)) {
    return `../server-functions/${name}/index.mjs`;
  }
  return null;
}

function workerSource(entryImport) {
  const importLiteral = JSON.stringify(entryImport);
  return [
    "//@ts-expect-error: Will be resolved by wrangler build",
    'import { handleCdnCgiImageRequest, handleImageRequest, isCdnCgiImageRequest } from "../cloudflare/images.js";',
    "//@ts-expect-error: Will be resolved by wrangler build",
    'import { runWithCloudflareRequestContext } from "../cloudflare/init.js";',
    "//@ts-expect-error: Will be resolved by wrangler build",
    'import { maybeGetSkewProtectionResponse } from "../cloudflare/skew-protection.js";',
    "// @ts-expect-error: Will be resolved by wrangler build",
    'import { handler as middlewareHandler } from "../middleware/handler.mjs";',
    "//@ts-expect-error: Will be resolved by wrangler build",
    'export { DOQueueHandler } from "../.build/durable-objects/queue.js";',
    "//@ts-expect-error: Will be resolved by wrangler build",
    'export { DOShardedTagCache } from "../.build/durable-objects/sharded-tag-cache.js";',
    "//@ts-expect-error: Will be resolved by wrangler build",
    'export { BucketCachePurge } from "../.build/durable-objects/bucket-cache-purge.js";',
    "export default {",
    "  async fetch(request, env, ctx) {",
    "    return runWithCloudflareRequestContext(request, env, ctx, async () => {",
    "      const response = maybeGetSkewProtectionResponse(request);",
    "      if (response) {",
    "        return response;",
    "      }",
    "      const url = new URL(request.url);",
    "      if (isCdnCgiImageRequest(url, request.headers)) {",
    "        return handleCdnCgiImageRequest(url, env);",
    "      }",
    "      if (",
    "        url.pathname ===",
    "        globalThis.__NEXT_BASE_PATH__ +",
    '          "/_next/image" +',
    '          (globalThis.__TRAILING_SLASH__ ? "/" : "")',
    "      ) {",
    "        return await handleImageRequest(url, request.headers, env);",
    "      }",
    "      const reqOrResp = await middlewareHandler(request, env, ctx);",
    "      if (reqOrResp instanceof Response) {",
    "        return reqOrResp;",
    "      }",
    "      // @ts-expect-error: resolved by wrangler build",
    `      const { handler } = await import(${importLiteral});`,
    "      return handler(reqOrResp, env, ctx, request.signal);",
    "    });",
    "  },",
    "};",
    "",
  ].join("\n");
}

if (!fs.existsSync(serverFns)) {
  console.error(
    "Missing .open-next/server-functions. Run cf-workflows-build first."
  );
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const present = fs.readdirSync(serverFns);
console.log("server-functions:", present.join(", "));

const fnDir = path.join(serverFns, NAME);
if (!fs.existsSync(fnDir)) {
  console.error(
    `Missing server-functions/${NAME}. Set CF_WORKFLOWS_WORKER=1 for the OpenNext build.`
  );
  process.exit(1);
}

patchNamedFunctionRequires(fnDir);

const entry = resolveEntry(NAME);
if (!entry) {
  console.error(`No handler.mjs or index.mjs under server-functions/${NAME}`);
  process.exit(1);
}

const out = path.join(outDir, `${NAME}.worker.js`);
fs.writeFileSync(out, workerSource(entry));
console.log(`wrote ${path.relative(appRoot, out)} -> ${entry}`);
console.log("done");
