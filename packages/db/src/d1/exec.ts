import { sql } from "drizzle-orm";
import type { AnyD1Database } from "drizzle-orm/d1";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";

import {
  acquireD1Lock,
  D1BatchRecorder,
  type D1LockStorage,
  flushBatch,
} from "./tx";

/**
 * Dialect-agnostic transaction seam.
 *
 * Shared packages call these with whatever `db` they already import. On
 * Postgres they get a real interactive transaction; on D1 they get the
 * `batch()` / `_d1_locks` lease semantics D1 actually supports. The callback
 * receives a handle typed like the caller's db, so `tx.query.*`, `tx.select`,
 * `tx.insert`, `tx.execute` keep working on either backend.
 */

type DbWithTransaction = {
  transaction<T>(fn: (tx: never) => Promise<T> | T): Promise<T>;
};

// The handle fn() receives. For a pg db it is the real transaction handle
// (the callback param of db.transaction); for anything else (the D1 client)
// it is the db itself — the D1 client already exposes the query surface.
// The recording proxy a D1 runTx callback receives: the write surface of the
// drizzle client plus `execute` (records raw SQL) and `run`/`all`/`get`/`values`
// throw for reads. Not a real D1Db — select/query/transaction throw.
export type D1TxHandle<TDb> = TDb & {
  // Accepts a drizzle SQLWrapper / SQL like the pg tx's .execute. The recorder
  // converts it via the client's dialect before batching.
  execute(q: unknown): Promise<unknown>;
};

export type TxFor<TDb> = TDb extends {
  transaction(fn: (tx: infer TTx) => unknown): unknown;
}
  ? // A D1 client still advertises .transaction (it throws). Its "tx" is the
    // recording proxy shaped like the db itself, so use TDb for D1 — detected
    // by the drizzle client's $client binding holding batch/prepare/exec.
    TDb extends { $client: { batch(...a: never[]): unknown } }
    ? D1TxHandle<TDb>
    : TTx
  : TDb;

/** True when `db` is (or wraps) a D1 binding. */
export function isD1(db: unknown): boolean {
  const client = (db as { $client?: unknown }).$client ?? db;
  return (
    typeof client === "object" &&
    client !== null &&
    "batch" in client &&
    "prepare" in client &&
    "exec" in client
  );
}

function d1Binding(db: unknown): D1LockStorage {
  const client =
    (db as { $client?: D1LockStorage }).$client ?? (db as D1LockStorage);
  return client;
}

interface RawD1 {
  prepare(query: string): {
    bind(...args: unknown[]): {
      run(): Promise<unknown>;
      all(): Promise<unknown>;
    };
  };
}

const RUN_TX_READ_ERR =
  "[d1] runTx() callbacks may only issue a fixed set of writes. This " +
  "callback needs a result mid-transaction (a read, .returning(), or a " +
  "statement awaited for its value), which cannot run inside an atomic " +
  "D1 batch. Use withSerialized() (@notra/db/d1/exec) instead.";

/** Thrown when a runTx callback tries to read or needs a mid-tx result. */
export class D1RunTxReadError extends Error {
  constructor() {
    super(RUN_TX_READ_ERR);
    this.name = "D1RunTxReadError";
  }
}

type ToSql = { toSQL(): { sql: string; params: unknown[] } };

function throwRead(): never {
  throw new D1RunTxReadError();
}

/**
 * Wrap a single write-builder so that:
 *  - chain methods (`.values/.set/.where/.onConflictDoUpdate/...`) forward and
 *    re-wrap the returned builder;
 *  - awaiting it (`.then`) records the SQL into `rec` instead of executing and
 *    resolves `[]` — sequencing the write without committing it;
 *  - anything needing a result (`.returning/.all/.get/.run/.$dynamic` reads,
 *    `prepare`) throws, because a batch cannot return mid-callback.
 */
function recordedBuilder<T extends object>(
  builder: T,
  rec: D1BatchRecorder
): T {
  // Methods that chain back to the same builder.
  const CHAIN = new Set([
    "values",
    "set",
    "where",
    "onConflictDoNothing",
    "onConflictDoUpdate",
    "with",
    "$dynamic",
  ]);
  // Methods that require a result mid-callback (not batch-safe).
  const NEEDS_RESULT = new Set([
    "all",
    "get",
    "run",
    "execute",
    "prepare",
    "iterator",
  ]);
  let recorded = false;
  return new Proxy(builder, {
    get(target, prop, receiver) {
      if (prop === "then") {
        // Awaiting the builder flushes it into the recorded set and resolves
        // an empty result; it does not execute against the db.
        return (
          resolve: (v: unknown) => void,
          reject?: (e: unknown) => void
        ) => {
          try {
            if (!recorded) {
              const q = (target as ToSql).toSQL();
              rec.record(q.sql, q.params);
              recorded = true;
            }
            resolve([]);
          } catch (e) {
            if (reject) {
              reject(e);
            } else {
              throw e;
            }
          }
        };
      }
      if (prop === "returning") {
        return throwRead;
      }
      if (NEEDS_RESULT.has(prop as string)) {
        return throwRead;
      }
      if (CHAIN.has(prop as string)) {
        const fn = Reflect.get(target, prop, receiver) as (
          ...a: unknown[]
        ) => unknown;
        return (...a: unknown[]) =>
          recordedBuilder(fn.apply(target, a) as T, rec);
      }
      if (prop === "toSQL") {
        return () => (target as ToSql).toSQL();
      }
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === "function") {
        return value.bind(target);
      }
      return value;
    },
  });
}

/**
 * Proxy over the D1 drizzle client that records writes into `rec` instead of
 * executing them, then a single `client.batch()` commits atomically.
 * `insert/update/delete` return recording builders; `execute` records raw
 * SQL; `select/query/transaction` throw (read-then-write must use
 * `withSerialized`).
 */
function recordingD1Db(real: object, rec: D1BatchRecorder): unknown {
  const WRITE = new Set(["insert", "update", "delete"]);
  return new Proxy(real, {
    get(target, prop, receiver) {
      if (WRITE.has(prop as string)) {
        const fn = Reflect.get(target, prop, receiver) as (
          ...a: unknown[]
        ) => object;
        return (...a: unknown[]) => recordedBuilder(fn.apply(target, a), rec);
      }
      if (prop === "execute") {
        // Raw SQL write. Convert a drizzle SQL/SQLWrapper to {sql,params}
        // via the async SQLite dialect so it can join the batch.
        const dialect = new SQLiteAsyncDialect();
        return (q: unknown) => {
          const built = dialect.sqlToQuery(q as never);
          rec.record(built.sql, built.params);
          return Promise.resolve([]);
        };
      }
      // select / query / transaction / $with / batch / etc. are reads or
      // unsupported inside a batch.
      return throwRead;
    },
  });
}

/**
 * `db.transaction(cb)` replacement for callers that issue a fixed set of
 * writes (no read-then-write isolation needed). On Postgres it is a real
 * transaction. On D1 the callback runs against a recorder: each awaited write
 * is captured, and a single `client.batch()` commits them all-or-nothing —
 * matching pg's atomicity. A callback that reads or needs a result mid-tx
 * throws `D1RunTxReadError` pointing to `withSerialized`.
 */
export async function runTx<TDb, T>(
  db: TDb,
  fn: (tx: TxFor<TDb>) => Promise<T>
): Promise<T> {
  if (isD1(db)) {
    const rec = new D1BatchRecorder();
    const result = await fn(
      recordingD1Db(db as unknown as object, rec) as TxFor<TDb>
    );
    await flushBatch(d1Binding(db) as AnyD1Database, rec);
    return result;
  }
  return (db as unknown as DbWithTransaction).transaction(
    (tx) => fn(tx as TxFor<TDb>) as Promise<T>
  );
}

/**
 * `pg_advisory_xact_lock` + transaction replacement. On Postgres this is a
 * real transaction that first takes the advisory lock. On D1 it acquires the
 * lease on `_d1_locks`, runs `fn` against the db, then releases — giving the
 * same mutual exclusion for read-then-write sequences.
 */
export async function withSerialized<TDb, T>(
  db: TDb,
  lockKey: string,
  fn: (tx: TxFor<TDb>) => Promise<T>,
  opts?: { ttlMs?: number; timeoutMs?: number }
): Promise<T> {
  if (isD1(db)) {
    const release = await acquireD1Lock(d1Binding(db), lockKey, opts);
    try {
      return await fn(db as unknown as TxFor<TDb>);
    } finally {
      await release();
    }
  }
  return (db as unknown as DbWithTransaction).transaction(async (tx) => {
    await (tx as { execute: (q: unknown) => Promise<unknown> }).execute(
      // Keep identical lock semantics: hash the key the same way the old
      // pg_advisory_xact_lock(hashtextextended(key, 0)) call did.
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`
    );
    return fn(tx as TxFor<TDb>);
  });
}
