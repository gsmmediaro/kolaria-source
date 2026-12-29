import { upstashCache } from "drizzle-orm/cache/upstash";
import {
  type AnyD1Database,
  drizzle,
  type DrizzleD1Database,
} from "drizzle-orm/d1";

import { applyPgCodec } from "./d1/pg-codec";
// biome-ignore lint/performance/noNamespaceImport: Required for drizzle
import * as schema from "./schema.sqlite";

const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

export type D1Db = DrizzleD1Database<typeof schema> & {
  $client: AnyD1Database;
};

/**
 * Create a drizzle client over a Cloudflare D1 binding.
 * `binding` is the D1Database from the Worker env (e.g. env.DB).
 */
export function createD1Db(binding: AnyD1Database): D1Db {
  const client = drizzle(binding, {
    cache:
      upstashUrl && upstashToken
        ? upstashCache({ url: upstashUrl, token: upstashToken, global: false })
        : undefined,
    schema,
  });

  // Callers hold pg table/column objects; without a swap, values would be
  // stored in pg wire forms (ISO text, {"a"} literals) under the
  // sqlite-schema columns. Swap every pg table/column/Param-encoder for its
  // sqlite twin so storage stays in the canonical sqlite form — see
  // ./d1/pg-codec.
  applyPgCodec(client);

  // drizzle's D1 .transaction() emits literal BEGIN/COMMIT as separate round
  // trips, which real D1 cannot hold open — a real interactive tx is
  // impossible. Rather than silently drop atomicity for multi-write
  // callbacks, fail fast so each callsite is migrated explicitly:
  //  - read-then-write / lock sites -> withSerialized() (./d1/exec)
  //  - fixed multi-write sets       -> db.batch([...])
  // This throws at call time, so an unported site can never ship a silent
  // non-atomic write.
  const raw = client as unknown as {
    transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
  };
  raw.transaction = () => {
    throw new Error(
      "[d1] db.transaction() is not supported on Cloudflare D1. " +
        "Use db.batch([...]) for fixed write sets or withSerialized() " +
        "(@notra/db/d1/exec) for read-then-write / locked sections."
    );
  };
  return client;
}

export { schema as d1Schema };
