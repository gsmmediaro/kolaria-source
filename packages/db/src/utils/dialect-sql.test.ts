import { describe, expect, it } from "bun:test";

import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

import { strLeft } from "./dialect-sql";

const posts = sqliteTable("posts", {
  markdown: text("markdown"),
});

// isD1() only probes for batch/prepare/exec, so a stub object stands in for
// a D1 binding; an empty object reads as pg.
const d1Stub = { batch() {}, prepare() {}, exec() {} };
const pgStub = {};

const dialect = new PgDialect();
const compile = (database: unknown) =>
  dialect.sqlToQuery(
    sql`select ${strLeft(database, posts.markdown, 2000)} from ${posts}`
  );

describe("strLeft", () => {
  it("emits left() on pg", () => {
    const q = compile(pgStub);
    expect(q.sql).toContain('left("posts"."markdown", ');
  });

  it("emits substr() on D1", () => {
    const q = compile(d1Stub);
    expect(q.sql).toContain('substr("posts"."markdown", 1, ');
    expect(q.sql).not.toContain("left(");
  });
});
