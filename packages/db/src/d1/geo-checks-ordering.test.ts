// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { sql } from "drizzle-orm";

import { db, setD1Binding } from "../drizzle";
import type { GeoCheckWrite } from "../types/geo-checks";
import {
  insertGeoMentionChecks,
  queryGeoCheckCompetitorPrompts,
  queryGeoCheckCompetitorPromptSummary,
  queryGeoCheckLanguageShare,
  queryGeoCheckOverview,
  queryGeoCheckPromptResults,
  queryGeoCheckPromptSummaries,
  queryGeoCheckSequenceResults,
} from "../utils/geo-checks";
import {
  queryGeoCheckPersonaActivity,
  queryGeoCheckPersonaResults,
  queryGeoCheckPersonaScans,
} from "../utils/geo-persona-checks";

/**
 * DISTINCT ON ordering oracle for the D1 ports of the geo-check queries.
 * Postgres implements each of these as `DISTINCT ON (group cols)` ordered by
 * group cols ASC then captured_at DESC, keeping the newest row per group.
 * SQLite has no DISTINCT ON, so the D1 arm selects group-contiguous rows and
 * keeps the first per group (takeFirstPerGroup). These tests pin that
 * contract: newest per group wins, and an exact captured_at tie resolves to
 * the first-inserted row (rowid order on SQLite — pg makes no stronger
 * guarantee for distinctOn ties either).
 *
 * Rows are written through the production insertGeoMentionChecks path so the
 * codec's canonical storage is exercised end to end.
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
          Promise.resolve({
            results: sqlite.prepare(q).all(...(args as never[])) as T[],
          }),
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
  sqlite.exec(
    `CREATE UNIQUE INDEX gmc_conflict_idx ON geo_mention_checks
       (scan_id, engine, prompt_id, turn, language)`
  );
  return { sqlite };
}

const SCOPE = { organizationId: "o1", projectId: "p1" };
const T1 = new Date("2026-11-01T00:00:00.000Z");
const T2 = new Date("2026-11-10T00:00:00.000Z");

function check(id: string, over: Partial<GeoCheckWrite>): GeoCheckWrite {
  return {
    id,
    organizationId: "o1",
    projectId: "p1",
    scanId: "s1",
    engine: "openai",
    promptId: "pr1",
    turn: 0,
    prompt: "q",
    answer: `a-${id}`,
    mentioned: true,
    ownedSourceCited: false,
    position: 1,
    sentiment: "positive",
    competitors: [],
    excerpt: "e",
    grounding: { queries: [], sources: [] },
    language: "English",
    finishReason: "stop",
    promptTokens: 1,
    outputTokens: 1,
    reasoningTokens: null,
    capturedAt: T1,
    ...over,
  };
}

describe("distinctOn tie ordering on D1 (sqlite oracle)", () => {
  it("queryGeoCheckPromptResults keeps the newest row per (prompt, engine)", async () => {
    d1Db();
    await insertGeoMentionChecks([
      check("old", { scanId: "s1", capturedAt: T1 }),
      check("new", { scanId: "s2", capturedAt: T2 }),
      check("gem", { scanId: "s2", engine: "gemini", capturedAt: T2 }),
      check("other-prompt", {
        scanId: "s2",
        promptId: "pr2",
        capturedAt: T1,
      }),
      // Exact captured_at tie in the same group: the first-inserted row is
      // first under SQLite rowid order and therefore wins the dedupe.
      check("tie-first", {
        scanId: "s3",
        promptId: "pr3",
        capturedAt: T2,
      }),
      check("tie-second", {
        scanId: "s4",
        promptId: "pr3",
        capturedAt: T2,
      }),
    ]);

    const rows = await queryGeoCheckPromptResults(SCOPE, undefined);
    const byGroup = new Map(rows.map((r) => [`${r.promptId}:${r.engine}`, r]));
    expect(byGroup.get("pr1:openai")?.answer).toBe("a-new");
    expect(byGroup.get("pr1:openai")?.lastCheckedAt).toBeInstanceOf(Date);
    expect(byGroup.get("pr1:openai")?.lastCheckedAt?.getTime()).toBe(
      T2.getTime()
    );
    expect(byGroup.get("pr1:gemini")?.answer).toBe("a-gem");
    expect(byGroup.get("pr2:openai")?.answer).toBe("a-other-prompt");
    expect(byGroup.get("pr3:openai")?.answer).toBe("a-tie-first");
    expect(rows).toHaveLength(4);

    // Outer ordering: newest group first.
    const limited = await queryGeoCheckPromptResults(SCOPE, undefined, 1);
    expect(limited).toHaveLength(1);
    expect(limited[0]?.lastCheckedAt?.getTime()).toBe(T2.getTime());
  });

  it("queryGeoCheckPromptSummaries dedupes then filters and pages in JS", async () => {
    d1Db();
    await insertGeoMentionChecks([
      // Stale row must not leak its mentioned=false into the latest summary.
      check("stale-unmentioned", {
        scanId: "s1",
        capturedAt: T1,
        mentioned: false,
      }),
      check("newest", { scanId: "s2", capturedAt: T2 }),
      check("gem", { scanId: "s2", engine: "gemini", capturedAt: T2 }),
      check("special", {
        scanId: "s2",
        promptId: "pr2",
        prompt: "special needle query",
        capturedAt: T2,
      }),
    ]);

    const mentioned = await queryGeoCheckPromptSummaries(SCOPE, undefined, {
      offset: 0,
      limit: 10,
      mentioned: true,
    });
    // pr1:openai's newest row is mentioned=true; all three groups match.
    expect(mentioned.map((r) => r.promptId).sort()).toEqual([
      "pr1",
      "pr1",
      "pr2",
    ]);

    const engineFiltered = await queryGeoCheckPromptSummaries(
      SCOPE,
      undefined,
      { offset: 0, limit: 10, engine: "openai" }
    );
    expect(engineFiltered.map((r) => r.engine)).toEqual(["openai", "openai"]);

    const needle = await queryGeoCheckPromptSummaries(SCOPE, undefined, {
      offset: 0,
      limit: 10,
      query: "special needle",
    });
    expect(needle).toHaveLength(1);
    expect(needle[0]?.promptId).toBe("pr2");
  });

  it("queryGeoCheckCompetitorPrompts scopes to a competitor and dedupes", async () => {
    d1Db();
    await insertGeoMentionChecks([
      check("old", {
        scanId: "s1",
        competitors: ["acme"],
        capturedAt: T1,
      }),
      check("new", {
        scanId: "s2",
        competitors: ["acme"],
        capturedAt: T2,
      }),
      check("other-brand", {
        scanId: "s2",
        competitors: ["rival"],
        capturedAt: T2,
      }),
    ]);

    const rows = await queryGeoCheckCompetitorPrompts(SCOPE, "acme", undefined);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.prompt).toBe("q");
    expect(rows[0]?.capturedAt.getTime()).toBe(T2.getTime());
  });

  it("queryGeoCheckCompetitorPromptSummary aggregates the deduped set", async () => {
    d1Db();
    await insertGeoMentionChecks([
      check("s1", { scanId: "s1", competitors: ["acme"], capturedAt: T1 }),
      check("s2", {
        scanId: "s2",
        competitors: ["acme"],
        capturedAt: T2,
        mentioned: false,
      }),
      check("gem", {
        scanId: "s2",
        engine: "gemini",
        competitors: ["acme"],
        capturedAt: T2,
      }),
      check("other-brand", {
        scanId: "s2",
        promptId: "pr2",
        competitors: ["rival"],
        capturedAt: T2,
      }),
    ]);

    const summary = await queryGeoCheckCompetitorPromptSummary(
      SCOPE,
      "acme",
      undefined
    );
    expect(summary.answers).toBe(2);
    expect(summary.prompts).toBe(1);
    expect(summary.engineIds.sort()).toEqual(["gemini", "openai"]);
    // The newest pr1:openai row is mentioned=false, so ownMentioned counts
    // only the gemini row.
    expect(summary.ownMentioned).toBe(1);
  });

  it("queryGeoCheckSequenceResults keeps newest per (sequence, turn, engine)", async () => {
    d1Db();
    await insertGeoMentionChecks([
      check("old", {
        scanId: "s1",
        sequenceId: "seq1",
        turn: 1,
        capturedAt: T1,
      }),
      check("new", {
        scanId: "s2",
        sequenceId: "seq1",
        turn: 1,
        capturedAt: T2,
      }),
      check("gem", {
        scanId: "s2",
        sequenceId: "seq1",
        turn: 1,
        engine: "gemini",
        capturedAt: T2,
      }),
      check("turn2", {
        scanId: "s2",
        sequenceId: "seq1",
        turn: 2,
        capturedAt: T1,
      }),
      check("other-seq", {
        scanId: "s2",
        sequenceId: "seq2",
        turn: 1,
        capturedAt: T2,
      }),
    ]);

    const rows = await queryGeoCheckSequenceResults(SCOPE, "seq1");
    const byGroup = new Map(
      rows.map((r) => [`${r.sequenceId}:${r.turn}:${r.engine}`, r])
    );
    expect(rows).toHaveLength(3);
    expect(byGroup.get("seq1:1:openai")?.answer).toBe("a-new");
    expect(byGroup.get("seq1:1:gemini")?.answer).toBe("a-gem");
    expect(byGroup.get("seq1:2:openai")?.answer).toBe("a-turn2");
  });

  it("queryGeoCheckPersonaResults keeps newest per (persona, turn, engine)", async () => {
    d1Db();
    await insertGeoMentionChecks([
      check("old", {
        scanId: "s1",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        turn: 1,
        capturedAt: T1,
      }),
      check("new", {
        scanId: "s2",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        turn: 1,
        capturedAt: T2,
      }),
      check("turn2", {
        scanId: "s2",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        turn: 2,
        capturedAt: T1,
      }),
      check("other-persona", {
        scanId: "s2",
        personaId: "per2",
        personaSnapshot: { version: "v1" } as never,
        turn: 1,
        capturedAt: T2,
      }),
    ]);

    const rows = await queryGeoCheckPersonaResults(SCOPE, "per1");
    const byGroup = new Map(rows.map((r) => [`${r.personaId}:${r.turn}`, r]));
    expect(rows).toHaveLength(2);
    expect(byGroup.get("per1:1")?.answer).toBe("a-new");
    expect(byGroup.get("per1:2")?.answer).toBe("a-turn2");
  });
});

// --- pg parity -------------------------------------------------------------
// Same fixtures through a real Postgres (distinctOn arms) vs the D1 client.
// Set KOLARIA_TEST_PG_DSN to run, e.g. the workstream's docker pg:
//   KOLARIA_TEST_PG_DSN=postgres://postgres:oracle@localhost:5433/oracle
// Exact captured_at ties are excluded: pg DISTINCT ON has no tie-breaker so
// its choice is unspecified; D1 returns the first-inserted row.
const PG_DSN = process.env.KOLARIA_TEST_PG_DSN;
// A skipped oracle proves nothing: in CI the DSN is mandatory, not optional.
if (process.env.CI && !PG_DSN) {
  throw new Error(
    "KOLARIA_TEST_PG_DSN is required in CI for the pg parity oracle"
  );
}

const PG_DDL = `CREATE TABLE geo_mention_checks (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  scan_id TEXT NOT NULL,
  engine TEXT NOT NULL,
  prompt_id TEXT NOT NULL,
  sequence_id TEXT,
  persona_id TEXT,
  persona_snapshot JSONB,
  turn INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  answer TEXT NOT NULL,
  mentioned BOOLEAN NOT NULL,
  owned_source_cited BOOLEAN NOT NULL,
  "position" INTEGER,
  sentiment TEXT,
  competitors TEXT[],
  excerpt TEXT,
  grounding JSONB,
  language TEXT,
  sources JSONB,
  finish_reason TEXT,
  prompt_tokens INTEGER,
  output_tokens INTEGER,
  reasoning_tokens INTEGER,
  zdr_enforced BOOLEAN,
  duration_ms INTEGER,
  cost_usd REAL,
  judge_tokens INTEGER,
  captured_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT now() NOT NULL
)`;

const PG_INDEX = `CREATE UNIQUE INDEX gmc_conflict_idx ON geo_mention_checks
  (scan_id, engine, prompt_id, turn, language)`;

async function onPg<T>(fn: () => Promise<T>): Promise<T> {
  setD1Binding(null);
  process.env.DATABASE_URL = PG_DSN as string;
  await db.execute(sql`DROP TABLE IF EXISTS geo_mention_checks`);
  await db.execute(sql.raw(PG_DDL));
  await db.execute(sql.raw(PG_INDEX));
  return fn();
}

async function onD1<T>(fn: () => Promise<T>): Promise<T> {
  d1Db();
  return fn();
}

/** Dates -> ms so pg timestamp reads compare to sqlite ms-int reads. */
function norm(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (v instanceof Date ? v.getTime() : v))
  );
}

describe.if(Boolean(PG_DSN))("pg parity (requires KOLARIA_TEST_PG_DSN)", () => {
  it("queryGeoCheckPromptResults matches pg for non-tie fixtures", async () => {
    const seed = [
      check("old", { scanId: "s1", capturedAt: T1 }),
      check("new", { scanId: "s2", capturedAt: T2 }),
      check("gem", { scanId: "s2", engine: "gemini", capturedAt: T2 }),
      check("other-prompt", {
        scanId: "s2",
        promptId: "pr2",
        capturedAt: T1,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPromptResults(SCOPE, undefined);
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPromptResults(SCOPE, undefined);
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
  });

  it("queryGeoCheckPromptSummaries matches pg", async () => {
    const seed = [
      check("stale-unmentioned", {
        scanId: "s1",
        capturedAt: T1,
        mentioned: false,
      }),
      check("newest", { scanId: "s2", capturedAt: T2 }),
      check("gem", { scanId: "s2", engine: "gemini", capturedAt: T2 }),
      check("special", {
        scanId: "s2",
        promptId: "pr2",
        prompt: "special needle query",
        capturedAt: T2,
      }),
    ];
    const query = {
      offset: 0,
      limit: 10,
      mentioned: true,
    };
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPromptSummaries(SCOPE, undefined, query);
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPromptSummaries(SCOPE, undefined, query);
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
  });

  it("queryGeoCheckCompetitorPrompts matches pg", async () => {
    const seed = [
      check("old", {
        scanId: "s1",
        competitors: ["acme"],
        capturedAt: T1,
      }),
      check("new", {
        scanId: "s2",
        competitors: ["acme"],
        capturedAt: T2,
      }),
      check("other-brand", {
        scanId: "s2",
        competitors: ["rival"],
        capturedAt: T2,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckCompetitorPrompts(SCOPE, "acme", undefined);
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckCompetitorPrompts(SCOPE, "acme", undefined);
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
  });

  it("queryGeoCheckCompetitorPromptSummary matches pg", async () => {
    const seed = [
      check("s1", { scanId: "s1", competitors: ["acme"], capturedAt: T1 }),
      check("s2", {
        scanId: "s2",
        competitors: ["acme"],
        capturedAt: T2,
        mentioned: false,
      }),
      check("gem", {
        scanId: "s2",
        engine: "gemini",
        competitors: ["acme"],
        capturedAt: T2,
      }),
      check("other-brand", {
        scanId: "s2",
        promptId: "pr2",
        competitors: ["rival"],
        capturedAt: T2,
      }),
    ];
    const pgResult = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckCompetitorPromptSummary(SCOPE, "acme", undefined);
    });
    const d1Result = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckCompetitorPromptSummary(SCOPE, "acme", undefined);
    });
    // engineIds order differs between the SQL shape and the JS dedupe;
    // the set is what the callers consume.
    expect(d1Result.engineIds.sort()).toEqual(pgResult.engineIds.sort());
    expect({ ...d1Result, engineIds: [] }).toEqual({
      ...pgResult,
      engineIds: [],
    });
  });

  it("queryGeoCheckSequenceResults matches pg", async () => {
    const seed = [
      check("old", {
        scanId: "s1",
        sequenceId: "seq1",
        turn: 1,
        capturedAt: T1,
      }),
      check("new", {
        scanId: "s2",
        sequenceId: "seq1",
        turn: 1,
        capturedAt: T2,
      }),
      check("gem", {
        scanId: "s2",
        sequenceId: "seq1",
        turn: 1,
        engine: "gemini",
        capturedAt: T2,
      }),
      check("turn2", {
        scanId: "s2",
        sequenceId: "seq1",
        turn: 2,
        capturedAt: T1,
      }),
      check("other-seq", {
        scanId: "s2",
        sequenceId: "seq2",
        turn: 1,
        capturedAt: T2,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckSequenceResults(SCOPE, "seq1");
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckSequenceResults(SCOPE, "seq1");
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
  });

  it("queryGeoCheckPersonaResults matches pg", async () => {
    const seed = [
      check("old", {
        scanId: "s1",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        turn: 1,
        capturedAt: T1,
      }),
      check("new", {
        scanId: "s2",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        turn: 1,
        capturedAt: T2,
      }),
      check("turn2", {
        scanId: "s2",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        turn: 2,
        capturedAt: T1,
      }),
      check("other-persona", {
        scanId: "s2",
        personaId: "per2",
        personaSnapshot: { version: "v1" } as never,
        turn: 1,
        capturedAt: T2,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPersonaResults(SCOPE, "per1");
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPersonaResults(SCOPE, "per1");
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
  });

  // max(captured_at) returns a Date on pg but an epoch-ms integer on D1.
  // Decoders must handle the number or they produce Invalid Date.
  const validDates = (rows: object[], key: string) =>
    rows.every((r) => {
      const v = (r as Record<string, unknown>)[key];
      return v instanceof Date && !Number.isNaN(v.getTime());
    });

  it("queryGeoCheckOverview lastCheckedAt decodes the epoch-ms aggregate", async () => {
    const seed = [
      check("a", { capturedAt: T1 }),
      // visibility 0 breaks the orderBy tie: gemini ranks last on both.
      check("b", {
        capturedAt: T2,
        engine: "gemini",
        mentioned: false,
        ownedSourceCited: false,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckOverview(SCOPE, undefined);
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckOverview(SCOPE, undefined);
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
    expect(validDates(d1Rows, "lastCheckedAt")).toBe(true);
  });

  it("queryGeoCheckLanguageShare lastCheckedAt decodes the epoch-ms aggregate", async () => {
    const seed = [
      check("a", { capturedAt: T1 }),
      // visibility 0 breaks the orderBy tie: German ranks last on both.
      check("b", {
        capturedAt: T2,
        language: "German",
        mentioned: false,
        ownedSourceCited: false,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckLanguageShare(SCOPE, undefined);
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckLanguageShare(SCOPE, undefined);
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
    expect(validDates(d1Rows, "lastCheckedAt")).toBe(true);
  });

  it("queryGeoCheckPersonaScans capturedAt decodes the epoch-ms aggregate", async () => {
    const seed = [
      check("p1", {
        scanId: "ps1",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        capturedAt: T1,
      }),
      check("p2", {
        scanId: "ps1",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        capturedAt: T2,
      }),
    ];
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPersonaScans(SCOPE, "per1");
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPersonaScans(SCOPE, "per1");
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
    expect(validDates(d1Rows, "capturedAt")).toBe(true);
  });

  it("queryGeoCheckPersonaActivity lastCheckedAt decodes the epoch-ms aggregate", async () => {
    const seed = [
      check("p1", {
        scanId: "ps1",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        capturedAt: T1,
      }),
      check("p2", {
        scanId: "ps1",
        personaId: "per1",
        personaSnapshot: { version: "v1" } as never,
        capturedAt: T2,
      }),
    ];
    const from = new Date(0);
    const to = new Date("2030-01-01T00:00:00.000Z");
    const pgRows = await onPg(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPersonaActivity(SCOPE, from, to);
    });
    const d1Rows = await onD1(async () => {
      await insertGeoMentionChecks(seed);
      return queryGeoCheckPersonaActivity(SCOPE, from, to);
    });
    expect(norm(d1Rows)).toEqual(norm(pgRows));
    expect(validDates(d1Rows, "lastCheckedAt")).toBe(true);
  });
});
