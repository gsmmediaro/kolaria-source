// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS_DIR = join(__dirname, "..", "..", "migrations-d1");

function applyMigration(db: Database, tag: string) {
  const file = readFileSync(join(MIGRATIONS_DIR, `${tag}.sql`), "utf8");
  for (const stmt of file.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed.length > 0) {
      db.exec(trimmed);
    }
  }
}

function ftsDb() {
  const db = new Database(":memory:");
  applyMigration(db, "0000_clammy_bruce_banner");
  applyMigration(db, "0001_mcp_tool_index_fts");
  return db;
}

function insertTool(
  db: Database,
  id: string,
  searchText: string,
  org = "org-1",
  integration = "int-1"
) {
  db.prepare(
    `INSERT INTO mcp_tool_index
      (id, organization_id, server_integration_id, server_tool_name,
       runtime_tool_name, input_schema, schema_hash, search_text)
     VALUES (?, ?, ?, ?, ?, '{}', 'h', ?)`
  ).run(id, org, integration, `srv_${id}`, `run_${id}`, searchText);
}

function matchIds(db: Database, term: string): number[] {
  return (
    db
      .prepare(
        `SELECT rowid FROM mcp_tool_index_fts
         WHERE mcp_tool_index_fts MATCH ? ORDER BY rowid`
      )
      .all(term) as { rowid: number }[]
  ).map((r) => r.rowid);
}

function rowidOf(db: Database, id: string): number {
  return (
    db.prepare("SELECT rowid FROM mcp_tool_index WHERE id = ?").get(id) as {
      rowid: number;
    }
  ).rowid;
}

describe("0001 mcp_tool_index_fts (sqlite oracle)", () => {
  it("rebuild seeds the index for rows present before the migration", () => {
    // Rows that pre-date the FTS migration: simulate by copying base rows
    // into a fresh 0001 application. applyMigration already ran rebuild on an
    // empty table, so seed base rows via a second table copy is not possible.
    // Instead verify rebuild semantics directly on a table populated before
    // the FTS objects exist: create base + rows, then run only the FTS sql.
    const db = new Database(":memory:");
    applyMigration(db, "0000_clammy_bruce_banner");
    insertTool(db, "t1", "deploy the staging worker");
    insertTool(db, "t2", "rollback a failed release");
    applyMigration(db, "0001_mcp_tool_index_fts");
    expect(matchIds(db, "deploy")).toEqual([rowidOf(db, "t1")]);
    expect(matchIds(db, "rollback")).toEqual([rowidOf(db, "t2")]);
    expect(matchIds(db, "release")).toEqual([rowidOf(db, "t2")]);
  });

  it("AFTER INSERT keeps new rows searchable", () => {
    const db = ftsDb();
    insertTool(db, "t1", "provision a preview database");
    insertTool(db, "t2", "rotate expired credentials");
    expect(matchIds(db, "provision")).toEqual([rowidOf(db, "t1")]);
    expect(matchIds(db, "credentials")).toEqual([rowidOf(db, "t2")]);
  });

  it("AFTER UPDATE replaces the indexed text", () => {
    const db = ftsDb();
    insertTool(db, "t1", "provision a preview database");
    db.prepare("UPDATE mcp_tool_index SET search_text = ? WHERE id = ?").run(
      "archive stale integrations",
      "t1"
    );
    expect(matchIds(db, "provision")).toEqual([]);
    expect(matchIds(db, "archive")).toEqual([rowidOf(db, "t1")]);
  });

  it("AFTER DELETE removes the row from the index", () => {
    const db = ftsDb();
    insertTool(db, "t1", "provision a preview database");
    insertTool(db, "t2", "provision a staging database");
    db.prepare("DELETE FROM mcp_tool_index WHERE id = ?").run("t1");
    expect(matchIds(db, "provision")).toEqual([rowidOf(db, "t2")]);
    db.prepare("DELETE FROM mcp_tool_index WHERE id = ?").run("t2");
    expect(matchIds(db, "provision")).toEqual([]);
  });
});
