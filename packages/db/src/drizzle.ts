import { attachDatabasePool } from "@vercel/functions";
import { upstashCache } from "drizzle-orm/cache/upstash";
import type { AnyD1Database } from "drizzle-orm/d1";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";

import { createD1Db, type D1Db } from "./drizzle-d1";
// biome-ignore lint/performance/noNamespaceImport: Required for drizzle-kit
import * as schema from "./schema";

const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

const dbByUrl = new Map<string, NodePgDatabase<typeof schema>>();

export function createDb(databaseUrl: string): NodePgDatabase<typeof schema> {
  const cached = dbByUrl.get(databaseUrl);
  if (cached) {
    return cached;
  }

  const client = drizzle({
    connection: {
      connectionString: databaseUrl,
      connectionTimeoutMillis: 10_000,
    },
    cache:
      upstashUrl && upstashToken
        ? upstashCache({
            url: upstashUrl,
            token: upstashToken,
            // Opt-in only: with `global: true` a cache miss paid 2 Upstash HTTP
            // round trips (HGET, then a write-back pipeline of HSET + HEXPIRE +
            // SADD) for a 1 s TTL. Query hashing is local, not a Redis RT.
            // Expensive, slowly changing queries opt in via `.$withCache(...)`.
            global: false,
          })
        : undefined,
    schema,
  });
  // Vercel Fluid only. On Workers this waitUntil never settles and the request hangs.
  if (process.env.NEXTJS_ENV !== "cloudflare") {
    attachDatabasePool(client.$client);
  }
  dbByUrl.set(databaseUrl, client);
  return client;
}

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("[ENV]: DATABASE_URL is not defined");
  }
  return url;
}

// --- D1 (Cloudflare) delegate ---------------------------------------------
// A Worker entry point calls setD1Binding(env.DB) once at startup; afterwards
// every `import { db }` in shared packages resolves to the D1 client instead
// of Postgres, so the same code path serves both backends.
let d1Client: D1Db | null = null;

// The OpenNext worker entry point and `initOpenNextCloudflareForDev` both
// publish `{ env, cf, ctx }` on globalThis under this symbol. Reading it lazily
// here makes the delegate self-configuring in every module graph (middleware,
// instrumentation, route handlers are separate graphs under `next dev`), with
// no ordering dependency on proxy.ts or instrumentation register().
const cloudflareContextSymbol = Symbol.for("__cloudflare-context__");

let d1FromEnv: D1Db | null = null;

function d1FromWorkerEnv(): D1Db | null {
  if (d1FromEnv) {
    return d1FromEnv;
  }
  const ctx = (globalThis as Record<symbol, { env?: { DB?: AnyD1Database } }>)[
    cloudflareContextSymbol
  ];
  const binding = ctx?.env?.DB;
  if (binding) {
    d1FromEnv = createD1Db(binding);
  }
  return d1FromEnv;
}

export function setD1Binding(binding: AnyD1Database | null): void {
  // null restores the Postgres path; tests use it to flip between backends.
  d1Client = binding ? createD1Db(binding) : null;
}

/** Test seam: return the proxy to Postgres after `setD1Binding`. */
export function clearD1Binding(): void {
  setD1Binding(null);
}

export function isD1Active(): boolean {
  return d1Client !== null || d1FromWorkerEnv() !== null;
}

/**
 * Lazy so Cloudflare can set DATABASE_URL from Hyperdrive per-request, and so
 * a registered D1 binding takes over transparently. `transaction` on the D1
 * delegate is routed by the seam (see ./d1/exec) — callers use it the same
 * way and get batch()/lease semantics on D1, a real tx on Postgres.
 */
export const db: NodePgDatabase<typeof schema> = new Proxy(
  {} as NodePgDatabase<typeof schema>,
  {
    get(_target, prop, _receiver) {
      const real = d1Client ?? d1FromWorkerEnv() ?? createDb(getDatabaseUrl());
      const value = Reflect.get(real, prop, real);
      return typeof value === "function" ? value.bind(real) : value;
    },
  }
);
