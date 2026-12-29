// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";

import { createD1Db } from "@notra/db/drizzle-d1";
import * as sqliteSchema from "@notra/db/schema-sqlite";
import {
  generateSQLiteDrizzleJson,
  generateSQLiteMigration,
} from "drizzle-kit/api";

// DDL generated once from the sqlite schema — the same tables migrations-d1
// creates on real D1, so columns/constraints track production.
let ddl: Promise<string[]> | null = null;
async function sqliteStatements() {
  ddl ??= (async () => {
    const [previous, current] = await Promise.all([
      generateSQLiteDrizzleJson({}),
      generateSQLiteDrizzleJson(sqliteSchema),
    ]);
    return generateSQLiteMigration(previous, current);
  })();
  return ddl;
}

/**
 * bun:sqlite-backed D1Database shim + drizzle-d1 client (same construction as
 * packages/db/src/d1/exec.test.ts). Real D1 accepts boolean bind params and
 * stores them as 0/1 integers; bun:sqlite does not, so the shim coerces —
 * matching what the real binding does.
 */
export async function createD1TestDb() {
  const sqlite = new Database(":memory:");
  for (const statement of await sqliteStatements()) {
    sqlite.exec(statement);
  }
  const bindArgs = (args: unknown[]) =>
    args.map((value) => {
      if (typeof value === "boolean") {
        return value ? 1 : 0;
      }
      return value;
    }) as never[];
  // testDb compiles pg `defaultNow()` to `now()` and inline `::type` casts
  // even through the D1 session. The sqlite schema stores timestamps as
  // integer ms and JSON as text, so rewrite to equivalent SQLite.
  const translateQuery = (query: string) =>
    query
      .replaceAll(
        "now()",
        "(cast((julianday('now') - 2440587.5) * 86400000 as integer))"
      )
      // pg empty-array literal: `{}` parses as [] via the pg array parser and
      // normalizes to `[]` for json_each.
      .replaceAll(/ARRAY\[\]\s*::\s*\w+(\[\])?/gi, "'{}'")
      .replaceAll(
        /::\s*(jsonb?|text|varchar|int(eger)?|bigint|smallint|bool(ean)?|timestamp(tz)?|timestamptz|date|numeric|real|double precision|uuid)(\[\])?/gi,
        ""
      );
  const binding = {
    exec: (query: string) => {
      sqlite.exec(translateQuery(query));
      return Promise.resolve();
    },
    prepare: (rawQuery: string) => {
      const query = translateQuery(rawQuery);
      const make = (args: unknown[]) => ({
        run: () => {
          const info = sqlite.prepare(query).run(...bindArgs(args));
          return Promise.resolve({
            success: true,
            meta: { changes: info.changes },
          });
        },
        first: <T>() =>
          Promise.resolve(sqlite.prepare(query).get(...bindArgs(args)) as T),
        // Real D1 returns { results } from .all(), not a bare array — drizzle's
        // D1 session destructures it, so a bare array reads as undefined.
        all: <T>() =>
          Promise.resolve({
            results: sqlite.prepare(query).all(...bindArgs(args)) as T[],
          }),
        raw: () => sqlite.prepare(query).values(...bindArgs(args)),
      });
      return {
        bind: (...args: unknown[]) => make(args),
        run: () => make([]).run(),
      };
    },
    // D1's batch is all-or-nothing; bun:sqlite can hold a real transaction.
    batch: async (statements: { run(): Promise<{ success: boolean }> }[]) => {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) {
          results.push(await statement.run());
        }
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { sqlite, client: createD1Db(binding as never) };
}
