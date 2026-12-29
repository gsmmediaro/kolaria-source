// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { createD1Db } from "../drizzle-d1";
import { runTx, withSerialized } from "./exec";

// The write-only tx sweep converted real callsites to runTx / withSerialized.
// These tests prove the conditional behavior those sites relied on is
// preserved under the D1 seam:
//  - insert-or-skip -> conditional counter bump (image-post / post-service)
//  - WHERE-guarded updates are a no-op when the parent row is absent (ingest)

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
        // drizzle-d1 calls .raw() for .returning()/.values(); D1 returns an
        // array of raw column-value arrays, one per row.
        raw: () => {
          const stmt = db.prepare(q);
          stmt.raw();
          return Promise.resolve(stmt.all(...(args as never[])) as unknown[]);
        },
      });
      return { bind: (...a: unknown[]) => mk(a), run: () => mk([]).run() };
    },
    batch: async (stmts: { run(): Promise<{ success: boolean }> }[]) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) {
          out.push(await s.run());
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

const posts = sqliteTable("posts", {
  id: text("id").primaryKey(),
  collectionId: text("collection_id").notNull(),
});
const collections = sqliteTable("post_collections", {
  id: text("id").primaryKey(),
  completedPostCount: integer("completed_post_count").notNull().default(0),
});

function d1Db() {
  const { db, binding } = makeBinding();
  const client = createD1Db(binding as never);
  return { db, client };
}

function seed() {
  const { db, client } = d1Db();
  db.exec(
    "CREATE TABLE posts (id TEXT PRIMARY KEY, collection_id TEXT NOT NULL)"
  );
  db.exec(
    "CREATE TABLE post_collections (id TEXT PRIMARY KEY, completed_post_count INTEGER NOT NULL DEFAULT 0)"
  );
  db.exec("INSERT INTO post_collections (id) VALUES ('c1')");
  return { db, client };
}

describe("tx-sweep conditional behavior on D1", () => {
  it("insert-or-skip: bumps the counter only when a post row is written", async () => {
    const { db, client } = seed();

    // Mirrors post-service/image-post-service: only bump the collection
    // counter when a post row is actually present. The sites read the post's
    // existence then conditionally write, so they need the withSerialized
    // lease for read-then-write exclusion, then a plain write.
    const insertIfAbsent = (postId: string) =>
      withSerialized(client, "post-collection:c1", async (tx) => {
        const existing = await db
          .prepare("SELECT id FROM posts WHERE id = ?")
          .get(postId);
        if (existing) {
          return true; // already existed -> deduplicated, skip counter
        }
        await tx.insert(posts).values({ id: postId, collectionId: "c1" });
        await tx
          .update(collections)
          .set({
            completedPostCount: sql`${collections.completedPostCount} + 1`,
          })
          .where(sql`${collections.id} = 'c1'`);
        return false;
      });

    const first = await insertIfAbsent("p1");
    const dupe = await insertIfAbsent("p1"); // same id -> skip
    const second = await insertIfAbsent("p2");

    expect(first).toBe(false);
    expect(dupe).toBe(true);
    expect(second).toBe(false);

    const count = db
      .prepare("SELECT completed_post_count AS n FROM post_collections")
      .get() as { n: number };
    // Two real inserts -> counter bumped exactly twice, not on the dupe.
    expect(count.n).toBe(2);
  });

  it("WHERE-guarded updates are a no-op when the parent row is absent", async () => {
    const { db, client } = d1Db();
    db.exec("CREATE TABLE orgs (id TEXT PRIMARY KEY, gen INTEGER NOT NULL)");
    db.exec(
      "CREATE TABLE projs (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, gen INTEGER NOT NULL)"
    );

    const orgs = sqliteTable("orgs", {
      id: text("id").primaryKey(),
      gen: integer("gen").notNull(),
    });
    const projs = sqliteTable("projs", {
      id: text("id").primaryKey(),
      orgId: text("org_id").notNull(),
      gen: integer("gen").notNull(),
    });

    // Mirrors ingest.rotateGeoIngestTokenGeneration: both updates are guarded
    // on the parent existing, then the new generation is read back.
    await runTx(client, async (tx) => {
      await tx
        .update(orgs)
        .set({ gen: sql`${orgs.gen} + 1` })
        .where(sql`${orgs.id} = 'missing-org'`);
      await tx
        .update(projs)
        .set({ gen: sql`${projs.gen} + 1` })
        .where(sql`${projs.orgId} = 'missing-org'`);
    });
    const org = db
      .prepare("SELECT id FROM orgs WHERE id = 'missing-org'")
      .get();
    expect(org).toBeNull();

    // With the parent present, both rows bump.
    db.exec("INSERT INTO orgs (id, gen) VALUES ('o1', 0)");
    db.exec("INSERT INTO projs (id, org_id, gen) VALUES ('p1', 'o1', 0)");
    await runTx(client, async (tx) => {
      await tx
        .update(orgs)
        .set({ gen: sql`${orgs.gen} + 1` })
        .where(sql`${orgs.id} = 'o1'`);
      await tx
        .update(projs)
        .set({ gen: sql`${projs.gen} + 1` })
        .where(sql`${projs.orgId} = 'o1'`);
    });
    const after = db
      .prepare(
        "SELECT (SELECT gen FROM orgs WHERE id='o1') AS og, (SELECT gen FROM projs WHERE id='p1') AS pg"
      )
      .get() as { og: number; pg: number };
    expect(after).toEqual({ og: 1, pg: 1 });
  });
});
