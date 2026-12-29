#!/usr/bin/env bun
/**
 * After OpenNext CF build, server-functions/{name} exist but worker.js only
 * imports default. Emit per-function worker entrypoints for preview wrangler.
 * Preview only; no DNS/routes.
 *
 * CF bundleServer only esbuilds default into handler.mjs. Named functions keep
 * OpenNext index.mjs; wrangler esbuilds that entry. Prefer handler.mjs when
 * present (default / post-custom-bundle).
 *
 * Usage (from apps/dashboard, after cf-build):
 *   bun ./scripts/cf-package-split-workers.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const openNext = path.join(appRoot, ".open-next");
const serverFns = path.join(openNext, "server-functions");
const outDir = path.join(openNext, "split-workers");

const NAMES = ["default", "rpc", "chat", "workflows", "onboarding", "api"];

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
  console.error("Missing .open-next/server-functions. Run cf-build first.");
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const present = fs.readdirSync(serverFns);
console.log("server-functions:", present.join(", "));

for (const name of NAMES) {
  const fnDir = path.join(serverFns, name);
  if (!fs.existsSync(fnDir)) {
    console.warn(`skip ${name}: directory missing (build may not have split)`);
    continue;
  }
  const entry = resolveEntry(name);
  if (!entry) {
    console.warn(`skip ${name}: no handler.mjs or index.mjs`);
    continue;
  }
  const out = path.join(outDir, `${name}.worker.js`);
  fs.writeFileSync(out, workerSource(entry));
  console.log(`wrote ${path.relative(appRoot, out)} -> ${entry}`);
}

console.log("done");
