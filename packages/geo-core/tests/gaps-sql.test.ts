// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { createD1Db } from "@notra/db/drizzle-d1";
import { geoMentionChecks } from "@notra/db/schema";
import { sql } from "drizzle-orm";

import { aiSearchQueriesSql } from "../src/geo/gaps";

// bun:sqlite-backed D1Database shim: prepare/bind/run/first/all + batch + exec.
function makeBinding() {
  const db = new Database(":memory:");
  const binding = {
    exec: (q: string) => {
      db.exec(q);
      return Promise.resolve();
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
        // Real D1 returns { results } from .all(), not a bare array.
        all: <T>() =>
          Promise.resolve({
            results: db.prepare(q).all(...(args as never[])) as T,
          }),
        raw: () => db.prepare(q).values(...(args as never[])),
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

function d1Db() {
  const { db, binding } = makeBinding();
  db.exec(
    "CREATE TABLE geo_mention_checks (" +
      "id TEXT PRIMARY KEY," +
      "engine TEXT NOT NULL," +
      "prompt TEXT NOT NULL," +
      "prompt_id TEXT NOT NULL," +
      "mentioned INTEGER NOT NULL," +
      "owned_source_cited INTEGER NOT NULL DEFAULT 0," +
      "competitors TEXT NOT NULL DEFAULT '[]'," +
      "grounding TEXT NOT NULL DEFAULT '{}'" +
      ")"
  );
  const client = createD1Db(binding as never);
  return { db, client };
}

function insertCheck(
  db: Database,
  id: string,
  fields: {
    engine?: string;
    prompt?: string;
    promptId?: string;
    mentioned?: boolean;
    ownedSourceCited?: boolean;
    competitors?: string[];
    queries?: string[];
  }
) {
  db.prepare(
    `INSERT INTO geo_mention_checks
      (id, engine, prompt, prompt_id, mentioned, owned_source_cited, competitors, grounding)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    fields.engine ?? "openai",
    fields.prompt ?? `prompt for ${id}`,
    fields.promptId ?? `p-${id}`,
    fields.mentioned ? 1 : 0,
    fields.ownedSourceCited ? 1 : 0,
    JSON.stringify(fields.competitors ?? []),
    JSON.stringify({ queries: fields.queries ?? [] })
  );
}

type QueryRow = {
  query: string;
  check_ids: string;
  mentioned_check_ids: string;
  covered_check_ids: string;
  engines: string;
  prompts: string;
  competitors: string;
};

async function runQuery(client: ReturnType<typeof createD1Db>) {
  const queries = sql`${geoMentionChecks.grounding}->'queries'`;
  return await client.all<QueryRow>(
    aiSearchQueriesSql(true, queries, sql`1 = 1`)
  );
}

describe("aiSearchQueriesSql on D1 (sqlite oracle)", () => {
  it("groups case-insensitively and picks the most frequent variant", async () => {
    const { db, client } = d1Db();
    // "best crm" appears 3x as lowercase, 1x capitalized — mode must pick it.
    insertCheck(db, "c1", {
      mentioned: true,
      queries: ["best crm", "best crm", "Best CRM"],
    });
    insertCheck(db, "c2", {
      engine: "claude",
      promptId: "p-x",
      competitors: ["acme"],
      queries: ["best crm"],
    });
    const rows = await runQuery(client);
    expect(rows).toHaveLength(1);
    expect(rows.at(0)?.query).toBe("best crm");
    expect(JSON.parse(rows.at(0)?.check_ids ?? "[]").sort()).toEqual([
      "c1",
      "c2",
    ]);
    expect(JSON.parse(rows.at(0)?.mentioned_check_ids ?? "[]")).toEqual(["c1"]);
    expect(JSON.parse(rows.at(0)?.covered_check_ids ?? "[]")).toEqual(["c1"]);
    expect(JSON.parse(rows.at(0)?.engines ?? "[]").sort()).toEqual([
      "claude",
      "openai",
    ]);
    // competitors only from the unmentioned check, as nested JSON arrays.
    expect(JSON.parse(rows.at(0)?.competitors ?? "[]")).toEqual([["acme"]]);
  });

  it("covered includes mentioned or cited, skips empty and non-array queries", async () => {
    const { db, client } = d1Db();
    insertCheck(db, "c1", {
      mentioned: false,
      ownedSourceCited: true,
      queries: ["monitor pricing", ""],
    });
    insertCheck(db, "c2", {
      engine: "claude",
      mentioned: false,
      queries: ["monitor pricing"],
    });
    insertCheck(db, "c3", { mentioned: false });
    db.prepare(
      "UPDATE geo_mention_checks SET grounding = ? WHERE id = 'c3'"
    ).run(JSON.stringify({ queries: "not-an-array" }));
    const rows = await runQuery(client);
    expect(rows).toHaveLength(1);
    expect(rows.at(0)?.query).toBe("monitor pricing");
    // c2 is neither mentioned nor cited -> only c1 is covered.
    expect(JSON.parse(rows.at(0)?.covered_check_ids ?? "[]")).toEqual(["c1"]);
    expect(JSON.parse(rows.at(0)?.check_ids ?? "[]").sort()).toEqual([
      "c1",
      "c2",
    ]);
  });

  it("orders groups by distinct check count and keeps separate groups", async () => {
    const { db, client } = d1Db();
    insertCheck(db, "c1", { mentioned: true, queries: ["alpha", "beta"] });
    insertCheck(db, "c2", {
      engine: "claude",
      mentioned: false,
      queries: ["alpha"],
    });
    insertCheck(db, "c3", {
      engine: "gemini",
      mentioned: false,
      queries: ["alpha", "beta"],
    });
    const rows = await runQuery(client);
    expect(rows).toHaveLength(2);
    // alpha has 3 distinct checks, beta has 2.
    expect(rows.map((r) => r.query)).toEqual(["alpha", "beta"]);
    expect(JSON.parse(rows.at(0)?.check_ids ?? "[]").sort()).toEqual([
      "c1",
      "c2",
      "c3",
    ]);
    expect(JSON.parse(rows.at(1)?.check_ids ?? "[]").sort()).toEqual([
      "c1",
      "c3",
    ]);
  });
});
