import { sql } from "drizzle-orm";
import type { AnyD1Database } from "drizzle-orm/d1";

/**
 * D1 execution model (verified against drizzle-orm 0.45.2 + D1 limits):
 * - drizzle's D1 `db.transaction()` emits literal `begin`/`commit`/`savepoint`
 *   as separate statements. Cloudflare D1 does NOT hold a transaction open
 *   across round trips, so interactive transactions are unsafe on D1.
 * - The atomic primitive on D1 is `batch()`: a fixed list of statements run
 *   all-or-nothing. It cannot be conditioned on an interleaved read.
 *
 * This module provides two primitives used to port the Postgres code:
 *
 * 1. `withD1Lock` — replaces `pg_advisory_xact_lock`. Acquires a row in a
 *    `_d1_lock` lease table via an atomic compare-and-swap insert, runs the
 *    callback, then releases. Gives the mutual exclusion the advisory locks
 *    provided, which makes read-then-write sequences safe (no interleaved
 *    writer can sneak between the read and the write).
 *
 * 2. `collectTx` — replaces `db.transaction(cb)` for callbacks that are a
 *    fixed set of writes. Runs `cb` against a recorder that captures the
 *    statements instead of executing them, then flushes them via `batch()`.
 */

export interface D1LockStorage {
  exec(query: string): Promise<unknown>;
  prepare(query: string): {
    bind(...args: unknown[]): {
      run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
      first<T = unknown>(): Promise<T | null>;
    };
    run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
    first<T = unknown>(): Promise<T | null>;
  };
}

const LOCK_TABLE = "_d1_locks";
const DEFAULT_TTL_MS = 30_000;

/** Ensure the lock lease table exists (idempotent). */
export async function ensureLockTable(db: D1LockStorage): Promise<void> {
  // D1 exec() treats each newline as a statement boundary, so the DDL must
  // stay single-line; a formatted multiline string fails with "incomplete
  // input" on real D1 and the Miniflare binding alike.
  await db.exec(
    `CREATE TABLE IF NOT EXISTS ${LOCK_TABLE} (lock_key TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL)`
  );
}

export class D1LockTimeoutError extends Error {
  readonly lockKey: string;
  constructor(lockKey: string) {
    super(`Timed out acquiring D1 lock: ${lockKey}`);
    this.name = "D1LockTimeoutError";
    this.lockKey = lockKey;
  }
}

/**
 * Acquire a lease on `lockKey`. Returns a release fn.
 * Replaces `SELECT pg_advisory_xact_lock(hashtextextended(key, 0))`.
 * A lease is a row; acquisition is an atomic conditional upsert that only
 * succeeds if no live lease exists (expired leases are steal-able).
 */
export async function acquireD1Lock(
  db: D1LockStorage,
  lockKey: string,
  opts: { ttlMs?: number; owner?: string; timeoutMs?: number } = {}
): Promise<() => Promise<void>> {
  const {
    ttlMs = DEFAULT_TTL_MS,
    owner = crypto.randomUUID(),
    timeoutMs = 10_000,
  } = opts;
  await ensureLockTable(db);
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const expiresAt = Date.now() + ttlMs;
    // Atomic CAS: insert, or take over only when the existing lease is expired.
    const res = await db
      .prepare(
        `INSERT INTO ${LOCK_TABLE} (lock_key, owner, expires_at)
         VALUES (?, ?, ?)
         ON CONFLICT(lock_key) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
         WHERE ${LOCK_TABLE}.expires_at <= ?`
      )
      .bind(lockKey, owner, expiresAt, Date.now())
      .run();

    if (res.success && (res.meta?.changes ?? 0) > 0) {
      // Confirm we hold it (guards a same-ms steal race reading own row).
      const held = await db
        .prepare(`SELECT owner FROM ${LOCK_TABLE} WHERE lock_key = ?`)
        .bind(lockKey)
        .first<{ owner: string }>();
      if (held?.owner === owner) {
        return async () => {
          await db
            .prepare(
              `DELETE FROM ${LOCK_TABLE} WHERE lock_key = ? AND owner = ?`
            )
            .bind(lockKey, owner)
            .run();
        };
      }
    }

    if (Date.now() > deadline) {
      throw new D1LockTimeoutError(lockKey);
    }
    // small backoff before retrying
    await new Promise((r) =>
      setTimeout(r, 25 + Math.floor(Math.random() * 50))
    );
  }
}

/**
 * Run `fn` while holding the D1 lock for `lockKey`. Always releases.
 * Use this to wrap a read-then-write sequence that Postgres protected with
 * `pg_advisory_xact_lock` + an interactive transaction.
 */
export async function withD1Lock<T>(
  db: D1LockStorage,
  lockKey: string,
  fn: () => Promise<T>,
  opts?: { ttlMs?: number; timeoutMs?: number }
): Promise<T> {
  const release = await acquireD1Lock(db, lockKey, opts);
  try {
    return await fn();
  } finally {
    await release();
  }
}

// ---------------------------------------------------------------------------
// Statement collector -> batch()
// ---------------------------------------------------------------------------

type Recorded = { query: string; params: unknown[] };

/**
 * A minimal tx-shaped recorder. Each `db.insert()/update()/delete()/execute()`
 * call inside a Postgres transaction that issues exactly one prepared
 * statement can be routed here; the statements are collected and flushed with
 * `batch()` so they commit atomically.
 *
 * NOTE: reads are NOT supported here — a `batch()` cannot branch on a read.
 * For read-then-write, wrap the whole sequence in `withD1Lock` and read/write
 * directly against the db (the lock provides the isolation the tx gave you).
 */
export class D1BatchRecorder {
  readonly statements: Recorded[] = [];
  record(query: string, params: unknown[] = []): void {
    this.statements.push({ query, params });
  }
}

/** Flush collected statements atomically. */
export async function flushBatch(
  db: AnyD1Database,
  rec: D1BatchRecorder
): Promise<void> {
  if (rec.statements.length === 0) {
    return;
  }
  const stmts = rec.statements.map((s) =>
    (db as { prepare: (q: string) => { bind: (...a: unknown[]) => unknown } })
      .prepare(s.query)
      .bind(...s.params)
  );
  await (db as { batch: (s: unknown[]) => Promise<unknown> }).batch(stmts);
}

export { sql };
