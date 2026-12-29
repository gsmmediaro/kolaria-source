import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const dir = resolve(__dirname);
const pg = readFileSync(resolve(dir, "schema.ts"), "utf8");
const lite = readFileSync(resolve(dir, "schema.sqlite.ts"), "utf8");

const tables = (src: string, fn: string) =>
  [...src.matchAll(new RegExp(`=\\s*${fn}\\(\\s*"([^"]+)"`, "g"))].map(
    (m) => m[1]
  );

// column names inside a table block: `prop: <builder>("col_name"`
const cols = (src: string) =>
  [...src.matchAll(/\w+:\s*\w+\(\s*"([^"]+)"/g)].map((m) => m[1]);

describe("pg <-> sqlite schema parity", () => {
  const pgTables = tables(pg, "pgTable");
  const liteTables = tables(lite, "sqliteTable");

  it("has identical table sets", () => {
    expect(liteTables.sort()).toEqual(pgTables.sort());
  });

  it("keeps every column name", () => {
    const pgCols = new Set(cols(pg));
    const liteCols = new Set(cols(lite));
    const dropped = [...pgCols].filter((c) => !liteCols.has(c));
    expect(dropped).toEqual([]);
  });

  it("has no leftover pg-only constructs in sqlite schema", () => {
    for (const bad of [
      "pgTable(",
      "pgEnum(",
      "jsonb(",
      "num_nonnulls",
      "to_tsvector",
      "::jsonb",
      'using("gin"',
    ]) {
      expect(lite.includes(bad)).toBe(false);
    }
  });
});
