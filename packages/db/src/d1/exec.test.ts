// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { createD1Db } from "../drizzle-d1";
import { D1RunTxReadError, runTx, withSerialized } from "./exec";

// bun:sqlite-backed D1Database shim: prepare/bind/run/first + batch + exec.
// batch() runs the bound statements inside a real local transaction so a
// failing statement rolls the whole set back, matching D1's atomic batch.
function makeBinding() {
  const db = new Database(":memory:");
  const binding = {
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
      const mk = (args: unknown[]) => ({
        // Throw on a failed statement like real D1, so batch() propagates and
        // the surrounding transaction rolls back.
        run: () => {
          const info = db.prepare(q).run(...(args as never[]));
          return Promise.resolve({
            success: true,
            meta: { changes: info.changes },
          });
        },
        first: <T>() =>
          Promise.resolve(db.prepare(q).get(...(args as never[])) as T),
        all: <T>() =>
          Promise.resolve(db.prepare(q).all(...(args as never[])) as T),
        // drizzle-d1 calls bind(...).raw() for select rows; bun:sqlite raw()
        // returns Uint8Array for TEXT, so values() is the D1-equivalent.
        raw: () => db.prepare(q).values(...(args as never[])),
      });
      return { bind: (...a: unknown[]) => mk(a), run: () => mk([]).run() };
    },
    // D1's batch is all-or-nothing. bun:sqlite can hold a real tx.
    batch: async (stmts: { run(): Promise<{ success: boolean }> }[]) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) {
          const r = await s.run();
          out.push(r);
        }
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db, binding };
}

const items = sqliteTable("exec_items", {
  id: text("id").primaryKey(),
  n: integer("n").notNull(),
});

// Drizzle-D1 client over the shim, so runTx sees isD1($client) === true and
// builds SQLite builders via the real drizzle-d1 dialect.
function d1Db() {
  const { db, binding } = makeBinding();
  const client = createD1Db(binding as never);
  return { db, client };
}

describe("runTx on D1 (batching oracle)", () => {
  it("commits a fixed multi-write set atomically", async () => {
    const { db, client } = d1Db();
    db.exec(
      "CREATE TABLE exec_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)"
    );
    await runTx(client, async (tx) => {
      await tx.insert(items).values({ id: "a", n: 1 });
      await tx.insert(items).values({ id: "b", n: 2 });
      await tx.insert(items).values({ id: "c", n: 3 });
    });
    const rows = db.prepare("SELECT id FROM exec_items ORDER BY id").all() as {
      id: string;
    }[];
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("rolls back the whole set when a later write violates a constraint", async () => {
    const { db, client } = d1Db();
    db.exec(
      "CREATE TABLE exec_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)"
    );
    await expect(
      runTx(client, async (tx) => {
        await tx.insert(items).values({ id: "a", n: 1 });
        // write 2 violates NOT NULL on n.
        await tx.execute(
          sql`INSERT INTO exec_items (id, n) VALUES (${"b"}, NULL)`
        );
        await tx.insert(items).values({ id: "c", n: 3 });
      })
    ).rejects.toThrow();
    const rows = db.prepare("SELECT id FROM exec_items").all();
    expect(rows).toEqual([]);
  });

  it("throws when the callback reads mid-transaction", async () => {
    const { db, client } = d1Db();
    db.exec(
      "CREATE TABLE exec_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)"
    );
    await expect(
      runTx(client, async (tx) => {
        await tx.insert(items).values({ id: "a", n: 1 });
        // A read inside runTx cannot run in a batch.
        await tx.select().from(items);
      })
    ).rejects.toBeInstanceOf(D1RunTxReadError);
    // Nothing should have been flushed.
    const rows = db.prepare("SELECT id FROM exec_items").all();
    expect(rows).toEqual([]);
  });

  it("throws when the callback awaits .returning() for a result", async () => {
    const { db, client } = d1Db();
    db.exec(
      "CREATE TABLE exec_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)"
    );
    await expect(
      runTx(client, async (tx) => {
        await tx
          .insert(items)
          .values({ id: "a", n: 1 })
          .returning({ id: items.id });
      })
    ).rejects.toBeInstanceOf(D1RunTxReadError);
  });
});

describe("withSerialized on D1 (lease + batch oracle)", () => {
  it("keeps no partial rows when a later write in the batch fails", async () => {
    const { db, client } = d1Db();
    db.exec(
      "CREATE TABLE exec_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)"
    );
    // The callsite shape: reads under the lease, then ONE runTx batch for all
    // writes. A mid-batch violation must leave the table empty.
    await expect(
      withSerialized(client, "exec-items:test", async (tx) => {
        const before = await tx.select().from(items);
        expect(before).toEqual([]);
        await runTx(tx, async (w) => {
          await w.insert(items).values({ id: "a", n: 1 });
          // write 2 violates NOT NULL on n — the whole batch rolls back.
          await w.execute(
            sql`INSERT INTO exec_items (id, n) VALUES (${"b"}, NULL)`
          );
        });
      })
    ).rejects.toThrow();
    const rows = db.prepare("SELECT id FROM exec_items").all();
    expect(rows).toEqual([]);
  });

  it("commits reads-then-one-batch as a unit under the lease", async () => {
    const { db, client } = d1Db();
    db.exec(
      "CREATE TABLE exec_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)"
    );
    const result = await withSerialized(
      client,
      "exec-items:test",
      async (tx) => {
        const before = await tx.select().from(items);
        await runTx(tx, async (w) => {
          await w.insert(items).values({ id: "a", n: 1 });
          await w.insert(items).values({ id: "b", n: before.length + 2 });
        });
        return tx.select().from(items);
      }
    );
    expect(result.map((r) => r.id)).toEqual(["a", "b"]);
    expect(result.at(1)?.n).toBe(2);
  });
});
