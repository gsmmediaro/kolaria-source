// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { desc, eq, gte, is, Param, sql, type SQL } from "drizzle-orm";
import { PgColumn } from "drizzle-orm/pg-core";

import { db, setD1Binding } from "../drizzle";
import { createD1Db } from "../drizzle-d1";
import { geoMentionChecks, organizations } from "../schema";

/**
 * Storage-codec oracle: values written through pg table objects must land in
 * the canonical sqlite form (epoch-ms ints, JSON text, 0/1), and reads
 * through pg column objects must decode from that form. Rows written by the
 * copy pipeline (same canonical form, via raw SQL) must read identically.
 *
 * Calls go through the `db` proxy the same way production code does. This
 * guards the pg-codec swap in createD1Db: without it, inserts stored
 * ISO text / {"a"} literals / a literal `now()` that fails on real D1, and
 * reads decoded through pg mappers (Invalid Date, 0/1, strings).
 */
function makeBinding() {
  const sqlite = new Database(":memory:");
  const binding = {
    exec: (q: string) => {
      sqlite.exec(q);
      return Promise.resolve();
    },
    prepare: (q: string) => {
      const mk = (args: unknown[]) => ({
        run: () => {
          const info = sqlite.prepare(q).run(...(args as never[]));
          return Promise.resolve({
            success: true,
            meta: { changes: info.changes },
          });
        },
        first: <T>() =>
          Promise.resolve(sqlite.prepare(q).get(...(args as never[])) as T),
        all: <T>() =>
          Promise.resolve(sqlite.prepare(q).all(...(args as never[])) as T),
        raw: () => sqlite.prepare(q).values(...(args as never[])),
      });
      return { bind: (...a: unknown[]) => mk(a), run: () => mk([]).run() };
    },
    batch: async (stmts: { run(): Promise<{ success: boolean }> }[]) => {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) {
          const r = await s.run();
          out.push(r);
        }
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { sqlite, binding };
}

function d1Db() {
  const { sqlite, binding } = makeBinding();
  setD1Binding(binding as never);
  sqlite.exec(`CREATE TABLE geo_mention_checks (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    scan_id TEXT NOT NULL,
    engine TEXT NOT NULL,
    prompt_id TEXT NOT NULL,
    sequence_id TEXT,
    persona_id TEXT,
    persona_snapshot TEXT,
    turn INTEGER NOT NULL,
    prompt TEXT NOT NULL,
    answer TEXT NOT NULL,
    mentioned INTEGER NOT NULL,
    owned_source_cited INTEGER NOT NULL,
    "position" INTEGER,
    sentiment TEXT,
    competitors TEXT,
    excerpt TEXT,
    grounding TEXT,
    language TEXT,
    sources TEXT,
    finish_reason TEXT,
    prompt_tokens INTEGER,
    output_tokens INTEGER,
    reasoning_tokens INTEGER,
    zdr_enforced INTEGER,
    duration_ms INTEGER,
    cost_usd REAL,
    judge_tokens INTEGER,
    captured_at INTEGER NOT NULL,
    created_at INTEGER DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL
  )`);
  return { sqlite };
}

const CAPTURED = new Date("2026-11-20T10:00:00.000Z");

function row(id: string, capturedAt = CAPTURED) {
  return {
    id,
    organizationId: "o1",
    projectId: "p1",
    scanId: "s1",
    engine: "openai" as const,
    promptId: "pr1",
    turn: 0,
    prompt: "q",
    answer: "a",
    mentioned: true,
    ownedSourceCited: false,
    competitors: ["acme", "rival"],
    grounding: { queries: ["x"], sources: [] },
    sources: [{ url: "https://x.com", title: null }],
    language: "English",
    costUsd: 0.01,
    capturedAt,
  };
}

describe("pg-codec: canonical sqlite storage through pg objects", () => {
  it("stores every column kind in sqlite form via insert(pgTable)", async () => {
    const { sqlite } = d1Db();
    await db.insert(geoMentionChecks).values(row("c1"));

    const raw = sqlite
      .prepare(
        `SELECT typeof(captured_at) AS cap_t, captured_at,
                typeof(created_at) AS crt_t,
                typeof(mentioned) AS men_t, mentioned,
                typeof(owned_source_cited) AS own_t, owned_source_cited,
                typeof(competitors) AS cmp_t, competitors,
                typeof(grounding) AS grd_t, grounding,
                typeof(cost_usd) AS cost_t, cost_usd
         FROM geo_mention_checks WHERE id = 'c1'`
      )
      .get() as {
      cap_t: string;
      captured_at: number;
      crt_t: string;
      men_t: string;
      mentioned: number;
      own_t: string;
      owned_source_cited: number;
      cmp_t: string;
      competitors: string;
      grd_t: string;
      grounding: string;
      cost_t: string;
      cost_usd: number;
    };

    expect(raw.cap_t).toBe("integer");
    expect(raw.captured_at).toBe(CAPTURED.getTime());
    // created_at was omitted from the insert: the DDL defaultNow() (a
    // julianday expression, not pg now()) must have supplied an epoch-ms int.
    expect(raw.crt_t).toBe("integer");
    expect(raw.men_t).toBe("integer");
    expect(raw.mentioned).toBe(1);
    expect(raw.owned_source_cited).toBe(0);
    expect(raw.cmp_t).toBe("text");
    expect(raw.competitors).toBe('["acme","rival"]');
    expect(raw.grd_t).toBe("text");
    expect(JSON.parse(raw.grounding)).toEqual({
      queries: ["x"],
      sources: [],
    });
    expect(["real", "integer"]).toContain(raw.cost_t);
    expect(raw.cost_usd).toBeCloseTo(0.01);
  });

  it("decodes runtime-written rows back to pg-model values", async () => {
    d1Db();
    await db.insert(geoMentionChecks).values(row("c1"));

    const rows = await db
      .select({
        mentioned: geoMentionChecks.mentioned,
        ownedSourceCited: geoMentionChecks.ownedSourceCited,
        competitors: geoMentionChecks.competitors,
        capturedAt: geoMentionChecks.capturedAt,
        createdAt: geoMentionChecks.createdAt,
        grounding: geoMentionChecks.grounding,
        sources: geoMentionChecks.sources,
      })
      .from(geoMentionChecks);

    expect(rows).toHaveLength(1);
    const r = rows[0];
    if (!r) {
      throw new Error("expected one row");
    }
    expect(r.mentioned).toBe(true);
    expect(r.ownedSourceCited).toBe(false);
    expect(r.competitors).toEqual(["acme", "rival"]);
    expect(r.capturedAt).toBeInstanceOf(Date);
    expect(r.capturedAt.getTime()).toBe(CAPTURED.getTime());
    expect(r.createdAt).toBeInstanceOf(Date);
    expect(r.grounding).toEqual({ queries: ["x"], sources: [] });
    expect(r.sources).toEqual([{ url: "https://x.com", title: null }]);
  });

  it("field-less select + join decodes joined columns via sqlite mappers", async () => {
    const { sqlite } = d1Db();
    sqlite.exec(`CREATE TABLE organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      logo TEXT,
      created_at INTEGER NOT NULL,
      metadata TEXT,
      heard_about_notra_source TEXT,
      heard_about_notra_other TEXT,
      geo_ingest_token_generation INTEGER NOT NULL DEFAULT 1,
      feedback_ingest_token_generation INTEGER NOT NULL DEFAULT 1,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      onboarding_dismissed INTEGER NOT NULL DEFAULT 0,
      onboarding_agent_ran INTEGER NOT NULL DEFAULT 0,
      onboarding_agent_started_at INTEGER,
      workos_org_id TEXT UNIQUE
    )`);
    await db.insert(organizations).values({
      id: "o1",
      name: "Org",
      slug: "org",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      onboardingCompleted: true,
    });
    await db.insert(geoMentionChecks).values(row("c1"));

    // No fields: drizzle adopts every table's columns — the joined table's
    // included — as the selection. Without the codec's join swap these would
    // decode through pg mappers (booleans -> raw 0/1, timestamps -> ints).
    const rows = await db
      .select()
      .from(geoMentionChecks)
      .innerJoin(
        organizations,
        eq(geoMentionChecks.organizationId, organizations.id)
      );

    expect(rows).toHaveLength(1);
    const org = rows[0]?.organizations;
    if (!org) {
      throw new Error("expected joined organizations object");
    }
    expect(org.onboardingCompleted).toBe(true);
    expect(org.createdAt).toBeInstanceOf(Date);
    expect(org.createdAt.getTime()).toBe(
      new Date("2026-01-01T00:00:00.000Z").getTime()
    );
  });

  it("decodes .returning() fields through sqlite mappers", async () => {
    d1Db();
    const inserted = await db
      .insert(geoMentionChecks)
      .values(row("c1"))
      .returning({
        mentioned: geoMentionChecks.mentioned,
        capturedAt: geoMentionChecks.capturedAt,
        competitors: geoMentionChecks.competitors,
      });
    const ins = inserted[0];
    if (!ins) {
      throw new Error("expected returned row");
    }
    expect(ins.mentioned).toBe(true);
    expect(ins.capturedAt).toBeInstanceOf(Date);
    expect(ins.capturedAt.getTime()).toBe(CAPTURED.getTime());
    expect(ins.competitors).toEqual(["acme", "rival"]);
  });

  it("encodes where/onConflict params through sqlite mappers", async () => {
    const { sqlite } = d1Db();
    const t1 = new Date("2026-11-01T00:00:00.000Z");
    const t2 = new Date("2026-11-10T00:00:00.000Z");
    // Copy-pipeline-shaped row: written as raw canonical SQL, not via drizzle.
    sqlite
      .prepare(
        `INSERT INTO geo_mention_checks (id, organization_id, project_id,
           scan_id, engine, prompt_id, turn, prompt, answer, mentioned,
           owned_source_cited, competitors, captured_at)
         VALUES ('copied', 'o1', 'p1', 's1', 'openai', 'pr1', 0, 'q', 'a', 1, 0,
                 '["copied"]', ${t1.getTime()})`
      )
      .run();
    await db.insert(geoMentionChecks).values(row("runtime", t2));

    // gte(pgCol, Date): the param encoder must be the sqlite column, so the
    // bound value is ms-int and can compare against int storage.
    const after = await db
      .select({ id: geoMentionChecks.id })
      .from(geoMentionChecks)
      .where(gte(geoMentionChecks.capturedAt, new Date("2026-11-05T00:00:00Z")))
      .orderBy(desc(geoMentionChecks.capturedAt));
    expect(after.map((r) => r.id)).toEqual(["runtime"]);

    // Ordering must be correct across runtime-written and copy-written rows.
    const all = await db
      .select({ id: geoMentionChecks.id, at: geoMentionChecks.capturedAt })
      .from(geoMentionChecks)
      .orderBy(desc(geoMentionChecks.capturedAt));
    expect(all.map((r) => r.id)).toEqual(["runtime", "copied"]);
    expect(all[1]?.at).toBeInstanceOf(Date);
    expect(all[1]?.at.getTime()).toBe(t1.getTime());

    // Boolean param: eq(pgBoolCol, true) must bind 1.
    const mentioned = await db
      .select({ id: geoMentionChecks.id })
      .from(geoMentionChecks)
      .where(eq(geoMentionChecks.mentioned, true));
    expect(mentioned).toHaveLength(2);
  });

  it("update(pgTable).set() writes canonical values", async () => {
    const { sqlite } = d1Db();
    await db.insert(geoMentionChecks).values(row("c1"));
    const t3 = new Date("2026-11-30T00:00:00.000Z");
    await db
      .update(geoMentionChecks)
      .set({ capturedAt: t3, competitors: ["new"], mentioned: false })
      .where(eq(geoMentionChecks.id, "c1"));

    const raw = sqlite
      .prepare(
        `SELECT typeof(captured_at) AS t, captured_at, competitors, mentioned
         FROM geo_mention_checks WHERE id = 'c1'`
      )
      .get() as {
      t: string;
      captured_at: number;
      competitors: string;
      mentioned: number;
    };
    expect(raw.t).toBe("integer");
    expect(raw.captured_at).toBe(t3.getTime());
    expect(raw.competitors).toBe('["new"]');
    expect(raw.mentioned).toBe(0);
  });

  it("insert on conflict targets resolve on sqlite columns", async () => {
    const { sqlite } = d1Db();
    sqlite.exec(
      `CREATE UNIQUE INDEX gmc_conflict_idx ON geo_mention_checks
         (scan_id, engine, prompt_id, turn, language)`
    );
    const first = row("c1");
    first.language = "English";
    await db.insert(geoMentionChecks).values(first);

    const dup = row("c2");
    dup.language = "English";
    await db
      .insert(geoMentionChecks)
      .values(dup)
      .onConflictDoNothing({
        target: [
          geoMentionChecks.scanId,
          geoMentionChecks.engine,
          geoMentionChecks.promptId,
          geoMentionChecks.turn,
          geoMentionChecks.language,
        ],
      });

    const n = sqlite
      .prepare("SELECT COUNT(*) AS n FROM geo_mention_checks")
      .get() as { n: number };
    expect(n.n).toBe(1);
  });

  it("throws on a raw Date param without a column encoder", () => {
    const { binding } = makeBinding();
    const client = createD1Db(binding as never) as unknown as {
      dialect: { sqlToQuery(q: SQL): unknown };
    };
    // A raw Date interpolated into sql`` has no column encoder, so the codec
    // rejects at query-build time instead of passing it to the D1 binder.
    expect(() =>
      client.dialect.sqlToQuery(sql`select ${new Date()} as now`)
    ).toThrow("raw Date param");
  });

  // The codec patches drizzle internals (builder stage methods, Param
  // encoders, dialect.sqlToQuery). If a drizzle upgrade renames or removes
  // any of them, this must fail loudly rather than let value mapping drift.
  it("guards the drizzle internals the codec patches", () => {
    const { binding } = makeBinding();
    const client = createD1Db(binding as never) as unknown as Record<
      string,
      unknown
    >;
    const asBuilder = (v: unknown) => v as Record<string, unknown>;
    const asFn = (v: unknown) => v as (...a: unknown[]) => unknown;

    const dialect = client.dialect as { sqlToQuery?: unknown };
    expect(typeof dialect.sqlToQuery).toBe("function");

    expect(typeof asBuilder(asFn(client.select)()).from).toBe("function");

    const insertBuilder = asBuilder(asFn(client.insert)(geoMentionChecks));
    expect(typeof insertBuilder.values).toBe("function");
    const insertExec = asBuilder(
      (insertBuilder.values as (...a: unknown[]) => unknown)({
        id: "x",
      } as never)
    );
    expect(typeof insertExec.returning).toBe("function");

    const updateBuilder = asBuilder(asFn(client.update)(geoMentionChecks));
    expect(typeof updateBuilder.set).toBe("function");
    const updateExec = asBuilder(
      (updateBuilder.set as (...a: unknown[]) => unknown)({
        id: "x",
      } as never)
    );
    expect(typeof updateExec.returning).toBe("function");

    const deleteExec = asBuilder(asFn(client.delete)(geoMentionChecks));
    expect(typeof deleteExec.returning).toBe("function");

    // Param carries the column encoder the sqlToQuery pre-pass swaps.
    const p = new Param(1, geoMentionChecks.id);
    expect(p.encoder).toBe(geoMentionChecks.id);
    expect(is(p, Param)).toBe(true);
    expect(is(geoMentionChecks.id, PgColumn)).toBe(true);
    const fragment = sql`${new Param(1, geoMentionChecks.capturedAt)}`;
    expect(Array.isArray(fragment.queryChunks)).toBe(true);
  });
});
