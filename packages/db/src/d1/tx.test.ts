// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, it } from "bun:test";

import { acquireD1Lock, D1LockTimeoutError, withD1Lock } from "./tx";

// bun:sqlite-backed adapter matching D1LockStorage's prepare/bind/run/first.
function makeDb(): {
  db: Database;
  store: import("./tx").D1LockStorage;
} {
  const db = new Database(":memory:");
  const store = {
    // Real D1 exec() treats each newline as a statement boundary, so split
    // the same way here — a multiline statement must fail like it does on a
    // real binding (see ensureLockTable's single-line DDL in ./tx).
    exec: (q: string) => {
      const run = () => {
        for (const line of q.split("\n")) {
          const stmt = line.trim();
          if (stmt.length > 0) {
            db.exec(stmt);
          }
        }
      };
      // Reject (not sync-throw) like the async real D1 binding.
      try {
        run();
        return Promise.resolve();
      } catch (e) {
        return Promise.reject(e);
      }
    },
    prepare: (q: string) => {
      const stmt = db.prepare(q);
      const bound = (...args: unknown[]) => ({
        run: () => {
          try {
            const info = stmt.run(...(args as never[]));
            return Promise.resolve({
              success: true,
              meta: { changes: info.changes },
            });
          } catch {
            return Promise.resolve({ success: false, meta: { changes: 0 } });
          }
        },
        first: <T>() => Promise.resolve(stmt.get(...(args as never[])) as T),
      });
      return {
        bind: bound,
        run: () => bound().run(),
        first: <T>() => bound().first<T>(),
      };
    },
  };
  return { db, store };
}

describe("d1 lock (sqlite oracle)", () => {
  let store: import("./tx").D1LockStorage;
  beforeEach(() => {
    store = makeDb().store;
  });

  it("serializes concurrent contenders on the same key", async () => {
    let inside = 0;
    let maxConcurrent = 0;
    const worker = () =>
      withD1Lock(store, "res:1", async () => {
        inside++;
        maxConcurrent = Math.max(maxConcurrent, inside);
        await new Promise((r) => setTimeout(r, 10));
        inside--;
      });
    await Promise.all([worker(), worker(), worker(), worker()]);
    expect(maxConcurrent).toBe(1);
  });

  it("times out when the lock is held past timeoutMs", async () => {
    const release = await acquireD1Lock(store, "res:2", { ttlMs: 5_000 });
    await expect(
      acquireD1Lock(store, "res:2", { timeoutMs: 150 })
    ).rejects.toBeInstanceOf(D1LockTimeoutError);
    await release();
  });

  it("steals an expired lease", async () => {
    // acquire with tiny ttl, then let it expire and re-acquire.
    await acquireD1Lock(store, "res:3", { ttlMs: 5 });
    await new Promise((r) => setTimeout(r, 30));
    const release = await acquireD1Lock(store, "res:3", { timeoutMs: 500 });
    await release();
  });

  it("release frees the lock for the next contender", async () => {
    const release = await acquireD1Lock(store, "res:4");
    await release();
    const r2 = await acquireD1Lock(store, "res:4", { timeoutMs: 500 });
    await r2();
  });

  it("shim exec rejects multiline statements like real D1", async () => {
    // The ensureLockTable DDL was a multiline template; real D1 exec() treats
    // each newline as a statement boundary and fails the fragment. Keep this
    // oracle so the shim can never drift back to accepting it.
    await expect(
      store.exec(
        "CREATE TABLE t_multi (\n  a TEXT PRIMARY KEY,\n  b INTEGER\n)"
      )
    ).rejects.toThrow();
    await expect(
      store.exec("CREATE TABLE t_one (a TEXT PRIMARY KEY, b INTEGER NOT NULL)")
    ).resolves.toBeUndefined();
  });
});
