// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { afterAll, describe, expect, it } from "bun:test";

import { withSerialized } from "@notra/db/d1/exec";
import { clearD1Binding, db, setD1Binding } from "@notra/db/drizzle";
import { mcpToolIndex } from "@notra/db/schema";
import {
  ilike as ilikeDialect,
  jsonArrayAppendAll,
  jsonArrayAppendDistinctCase,
  jsonArrayContainsEntry,
  jsonBoolEq,
} from "@notra/db/utils/dialect-sql";
import type { UIMessage } from "ai";
import { not, sql } from "drizzle-orm";
import { pgTable, jsonb, text as pgText } from "drizzle-orm/pg-core";
import { sqliteTable, text as sqliteText } from "drizzle-orm/sqlite-core";

import {
  appendChatMessageIfMissing,
  replaceChatHistory,
  saveChatMessage,
  upsertChatMessageById,
} from "../src/chat/history";
import { updateMcpToolActionPhrases } from "../src/integrations/mcp-store";
import { searchMcpToolIndex } from "../src/integrations/mcp-tool-index";
import {
  closeContentPublicationForPullRequest,
  recordContentPublication,
  syncContentPublication,
} from "../src/utils/content-publication";

/**
 * pg-vs-D1 oracle tests for the dialect-branched rewrites. Every scenario
 * seeds the same fixture into the real Postgres oracle AND a bun:sqlite
 * D1 shim, runs the production code path unchanged, and asserts identical
 * results. The pg arm must stay byte-identical; the D1 arm must be
 * semantically equal.
 *
 * pg oracle: `ORACLE_DATABASE_URL` (default: the local docker oracle).
 */

const ORACLE_URL =
  process.env.ORACLE_DATABASE_URL ??
  "postgres://postgres:oracle@localhost:5433/oracle";

// --- bun:sqlite-backed D1Database shim (same shape as exec.test.ts) --------
// batch() wraps the bound statements in a real local transaction so a
// failing statement rolls the whole set back, matching D1's atomic batch.
function makeBinding() {
  const raw = new Database(":memory:");
  const binding = {
    exec: (q: string) => {
      raw.exec(q);
      return Promise.resolve();
    },
    prepare: (q: string) => {
      const mk = (args: unknown[]) => ({
        run: () => {
          const info = raw.prepare(q).run(...(args as never[]));
          return Promise.resolve({
            success: true,
            meta: { changes: info.changes },
          });
        },
        first: <T>() =>
          Promise.resolve(raw.prepare(q).get(...(args as never[])) as T),
        // real D1 stmt.all() resolves {results, meta}; drizzle-d1 unwraps
        // `.results` for field-less reads (db.all(sql)).
        all: <T>() =>
          Promise.resolve({
            results: raw.prepare(q).all(...(args as never[])) as T,
            meta: {},
          }),
        // drizzle-d1 calls bind(...).raw() for select rows; bun:sqlite raw()
        // returns Uint8Array for TEXT, so values() is the D1-equivalent.
        raw: () => raw.prepare(q).values(...(args as never[])),
      });
      return { bind: (...a: unknown[]) => mk(a), run: () => mk([]).run() };
    },
    batch: async (stmts: { run(): Promise<{ success: boolean }> }[]) => {
      raw.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) {
          out.push(await s.run());
        }
        raw.exec("COMMIT");
        return out;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { raw, binding };
}

// --- backend switch -------------------------------------------------------

function usePg() {
  clearD1Binding();
  process.env.DATABASE_URL = ORACLE_URL;
}

function useD1() {
  const { raw, binding } = makeBinding();
  setD1Binding(binding as never);
  return raw;
}

async function execPg(q: string) {
  await db.execute(sql.raw(q));
}

// `db` is typed as the pg client; the sqlite dialect methods only exist on
// the D1 delegate (the proxy resolves per call).
const d1Db = db as unknown as {
  all(q: unknown): Promise<Record<string, unknown>[]>;
  run(q: unknown): Promise<unknown>;
};

// --- fixture DDL ----------------------------------------------------------
// Minimal tables carrying every column the touched queries select. Column
// names and types mirror schema.ts (pg) / schema.sqlite.ts (d1).

const PG_DDL = `
  drop table if exists mcp_tool_index cascade;
  drop table if exists mcp_server_integrations cascade;
  drop table if exists chat_sessions cascade;
  drop table if exists oracle_json cascade;
  drop table if exists content_publications cascade;
  drop table if exists posts cascade;
  create table chat_sessions (
    id text primary key,
    organization_id text not null,
    content_id text,
    project_id text,
    title text not null,
    messages jsonb not null default '[]'::jsonb,
    pinned_at timestamp,
    deleted_at timestamp,
    external_channel_source text,
    external_channel_id text,
    created_at timestamp not null default now(),
    updated_at timestamp not null default now()
  );
  create table mcp_server_integrations (
    id text primary key,
    organization_id text not null,
    created_by_user_id text not null default 'u1',
    name text not null,
    url text not null,
    description text,
    resource_type text not null default 'connection',
    author text,
    website_url text,
    brand_color text,
    logo_light_url text,
    logo_dark_url text,
    banner_url text,
    slug text,
    category text,
    store_featured_at timestamp,
    store_source_integration_id text,
    store_status text not null default 'draft',
    review_note text,
    submitted_at timestamp,
    reviewed_at timestamp,
    auth_type text not null default 'none',
    encrypted_headers jsonb not null default '{}'::jsonb,
    enabled boolean not null default true,
    last_tool_sync_at timestamp,
    tool_sync_status text not null default 'idle',
    tool_sync_error text,
    indexed_tool_count int not null default 0,
    created_at timestamp not null default now(),
    updated_at timestamp not null default now()
  );
  create table mcp_tool_index (
    id text primary key,
    organization_id text not null,
    server_integration_id text not null,
    server_tool_name text not null,
    runtime_tool_name text not null,
    title text,
    description text,
    action_phrase_present text,
    action_phrase_past text,
    input_schema jsonb not null,
    output_schema jsonb,
    annotations jsonb,
    meta jsonb,
    schema_hash text not null,
    search_text text not null,
    status text not null default 'active',
    last_seen_at timestamp,
    last_indexed_at timestamp not null default now(),
    error_message text,
    created_at timestamp not null default now(),
    updated_at timestamp not null default now()
  );
  create table oracle_json (
    id text primary key,
    arr jsonb not null default '[]'::jsonb,
    name text not null default ''
  );
  create table posts (
    id text primary key,
    organization_id text not null,
    collection_id text not null default 'col1',
    title text not null default '',
    slug text,
    content text not null default '',
    html_url text,
    markdown text,
    recommendations text,
    content_type text not null default 'blog',
    content_subtype text,
    source_metadata jsonb,
    github_publish jsonb,
    status text not null default 'draft',
    created_at timestamp not null default now(),
    updated_at timestamp not null default now()
  );
  create table content_publications (
    id text primary key,
    organization_id text not null,
    post_id text not null,
    repository_id text not null,
    owner text not null,
    repo text not null,
    path text not null,
    branch text not null,
    pull_request_number integer not null,
    pull_request_url text not null,
    head_sha text,
    status text not null default 'open',
    created_at timestamp not null default now(),
    updated_at timestamp not null default now()
  );
`;

const SQLITE_DDL = `
  CREATE TABLE chat_sessions (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    content_id TEXT,
    project_id TEXT,
    title TEXT NOT NULL,
    messages TEXT NOT NULL DEFAULT '[]',
    pinned_at INTEGER,
    deleted_at INTEGER,
    external_channel_source TEXT,
    external_channel_id TEXT,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE mcp_server_integrations (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    created_by_user_id TEXT NOT NULL DEFAULT 'u1',
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT,
    resource_type TEXT NOT NULL DEFAULT 'connection',
    author TEXT,
    website_url TEXT,
    brand_color TEXT,
    logo_light_url TEXT,
    logo_dark_url TEXT,
    banner_url TEXT,
    slug TEXT,
    category TEXT,
    store_featured_at INTEGER,
    store_source_integration_id TEXT,
    store_status TEXT NOT NULL DEFAULT 'draft',
    review_note TEXT,
    submitted_at INTEGER,
    reviewed_at INTEGER,
    auth_type TEXT NOT NULL DEFAULT 'none',
    encrypted_headers TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_tool_sync_at INTEGER,
    tool_sync_status TEXT NOT NULL DEFAULT 'idle',
    tool_sync_error TEXT,
    indexed_tool_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE mcp_tool_index (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    server_integration_id TEXT NOT NULL,
    server_tool_name TEXT NOT NULL,
    runtime_tool_name TEXT NOT NULL,
    title TEXT,
    description TEXT,
    action_phrase_present TEXT,
    action_phrase_past TEXT,
    input_schema TEXT NOT NULL,
    output_schema TEXT,
    annotations TEXT,
    meta TEXT,
    schema_hash TEXT NOT NULL,
    search_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    last_seen_at INTEGER,
    last_indexed_at INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE VIRTUAL TABLE mcp_tool_index_fts USING fts5(
    search_text,
    content='mcp_tool_index',
    content_rowid='rowid'
  );
  CREATE TRIGGER mcp_tool_index_fts_after_insert AFTER INSERT ON mcp_tool_index BEGIN
    INSERT INTO mcp_tool_index_fts(rowid, search_text) VALUES (new.rowid, new.search_text);
  END;
  CREATE TRIGGER mcp_tool_index_fts_after_update AFTER UPDATE ON mcp_tool_index BEGIN
    INSERT INTO mcp_tool_index_fts(mcp_tool_index_fts, rowid, search_text) VALUES ('delete', old.rowid, old.search_text);
    INSERT INTO mcp_tool_index_fts(rowid, search_text) VALUES (new.rowid, new.search_text);
  END;
  CREATE TRIGGER mcp_tool_index_fts_after_delete AFTER DELETE ON mcp_tool_index BEGIN
    INSERT INTO mcp_tool_index_fts(mcp_tool_index_fts, rowid, search_text) VALUES ('delete', old.rowid, old.search_text);
  END;
  CREATE TABLE oracle_json (
    id TEXT PRIMARY KEY,
    arr TEXT NOT NULL DEFAULT '[]',
    name TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE posts (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    collection_id TEXT NOT NULL DEFAULT 'col1',
    title TEXT NOT NULL DEFAULT '',
    slug TEXT,
    content TEXT NOT NULL DEFAULT '',
    html_url TEXT,
    markdown TEXT,
    recommendations TEXT,
    content_type TEXT NOT NULL DEFAULT 'blog',
    content_subtype TEXT,
    source_metadata TEXT,
    github_publish TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE content_publications (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    post_id TEXT NOT NULL,
    repository_id TEXT NOT NULL,
    owner TEXT NOT NULL,
    repo TEXT NOT NULL,
    path TEXT NOT NULL,
    branch TEXT NOT NULL,
    pull_request_number INTEGER NOT NULL,
    pull_request_url TEXT NOT NULL,
    head_sha TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
`;

// --- fixture rows ---------------------------------------------------------

const msg = (
  id: string,
  text: string,
  role: "user" | "assistant" | "system" = "user"
): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", text }],
});

const CHAT_SEED = [
  msg("m1", "hello world"),
  msg("m2", "second"),
  msg("m3", "third", "assistant"),
];

interface ToolSeed {
  id: string;
  runtimeToolName: string;
  serverToolName: string;
  searchText: string;
}

const MCP_INTEGRATION = {
  id: "int1",
  name: "GitHub",
  url: "https://mcp.github.example/sse",
};

const MCP_TOOLS: ToolSeed[] = [
  // 'create issue' twice in a short doc -> strongest match on both rankers.
  {
    id: "t1",
    runtimeToolName: "srv_create_issue",
    serverToolName: "create_issue",
    searchText: "create issue",
  },
  // same terms spread across a long doc -> strictly lower rank than t1 on
  // both backends (ts_rank_cd cover density AND bm25 agree; adjacent terms
  // in a long doc tie-break differently per backend and prove nothing).
  {
    id: "t2",
    runtimeToolName: "srv_create_full_ticket",
    serverToolName: "create_full_ticket",
    searchText:
      "create a repository issue with labels assignees projects milestones comments attachments status and links",
  },
  // 'github' only via the fts/ilike server-name and search_text arms.
  {
    id: "t3",
    runtimeToolName: "srv_list_prs",
    serverToolName: "list_pull_requests",
    searchText: "list pull requests in a github repository",
  },
  // matches nothing in the test queries.
  {
    id: "t4",
    runtimeToolName: "srv_delete_branch",
    serverToolName: "delete_branch",
    searchText: "delete a branch",
  },
];

async function seedChatPg() {
  await execPg(
    `insert into chat_sessions (id, organization_id, title, messages)
     values ('c1', 'o1', 'seed', '${JSON.stringify(CHAT_SEED)}'::jsonb)`
  );
}

function seedChatSqlite(raw: Database) {
  raw.exec(
    `INSERT INTO chat_sessions (id, organization_id, title, messages, created_at, updated_at)
     VALUES ('c1', 'o1', 'seed', '${JSON.stringify(CHAT_SEED)}', 1000, 1000)`
  );
}

async function seedMcpPg() {
  await execPg(
    `insert into mcp_server_integrations (id, organization_id, name, url)
     values ('${MCP_INTEGRATION.id}', 'o1', '${MCP_INTEGRATION.name}', '${MCP_INTEGRATION.url}')`
  );
  for (const t of MCP_TOOLS) {
    await execPg(
      `insert into mcp_tool_index
        (id, organization_id, server_integration_id, server_tool_name,
         runtime_tool_name, input_schema, schema_hash, search_text)
       values ('${t.id}', 'o1', '${MCP_INTEGRATION.id}', '${t.serverToolName}',
         '${t.runtimeToolName}', '{}'::jsonb, 'h', '${t.searchText}')`
    );
  }
}

function seedMcpSqlite(raw: Database) {
  raw.exec(
    `INSERT INTO mcp_server_integrations (id, organization_id, name, url)
     VALUES ('${MCP_INTEGRATION.id}', 'o1', '${MCP_INTEGRATION.name}', '${MCP_INTEGRATION.url}')`
  );
  for (const t of MCP_TOOLS) {
    raw.exec(
      `INSERT INTO mcp_tool_index
        (id, organization_id, server_integration_id, server_tool_name,
         runtime_tool_name, input_schema, schema_hash, search_text, created_at, updated_at, last_indexed_at)
       VALUES ('${t.id}', 'o1', '${MCP_INTEGRATION.id}', '${t.serverToolName}',
         '${t.runtimeToolName}', '{}', 'h', '${t.searchText}', 1000, 1000, 1000)`
    );
  }
}

// --- read-back helpers ----------------------------------------------------

async function readMessagesPg(chatId: string): Promise<unknown[]> {
  const res = await db.execute(
    sql`select messages from chat_sessions where id = ${chatId}`
  );
  return (res.rows[0] as { messages: unknown[] }).messages;
}

function readMessagesSqlite(raw: Database, chatId: string): unknown[] {
  const row = raw
    .prepare(`SELECT messages FROM chat_sessions WHERE id = ?`)
    .get(chatId) as { messages: string };
  return JSON.parse(row.messages) as unknown[];
}

// ==========================================================================

describe("chat_sessions json ops: pg vs D1 oracle", () => {
  async function runScenario() {
    // The ops drive every rewritten fragment in history.ts: the `::jsonb`
    // insert, `|| '[]'::jsonb` conflict append, `@>` dup probe, the
    // jsonb_agg/jsonb_array_elements replace-or-append CASE, and the
    // `->-1->>'id'` / jsonb_array_length optimistic-concurrency guards.
    const results: {
      appended: boolean;
      dupSkip: boolean;
      dupAppend: boolean;
      replaced: boolean;
      appendedByUpsert: boolean;
      guardedOk: boolean;
      guardedReject: boolean;
      messages: unknown[];
    } = {} as never;

    results.appended = await saveChatMessage(
      "o1",
      "c1",
      msg("m9", "ninth", "assistant")
    );
    results.dupSkip = await appendChatMessageIfMissing(
      "o1",
      "c1",
      msg("m3", "third", "assistant")
    );
    results.dupAppend = await appendChatMessageIfMissing(
      "o1",
      "c1",
      msg("m4", "fourth")
    );
    results.replaced = await upsertChatMessageById(
      "o1",
      "c1",
      msg("m2", "second-edited", "assistant")
    );
    results.appendedByUpsert = await upsertChatMessageById(
      "o1",
      "c1",
      msg("m5", "fifth")
    );
    // Optimistic-concurrency guard: last message id must match m5.
    results.guardedOk = await replaceChatHistory(
      "o1",
      "c1",
      [msg("n1", "new era")],
      null,
      "m5"
    );
    // And a stale guard must be rejected without touching the row.
    results.guardedReject = await replaceChatHistory(
      "o1",
      "c1",
      [msg("n2", "should not land")],
      null,
      "m1"
    );
    return results;
  }

  it("produces identical message arrays and booleans on both backends", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedChatPg();
    const pgResults = await runScenario();
    pgResults.messages = await readMessagesPg("c1");

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedChatSqlite(raw);
    const d1Results = await runScenario();
    d1Results.messages = readMessagesSqlite(raw, "c1");

    expect(d1Results).toEqual(pgResults);
    // The exact expected state: guards reject stale, all ops keep order.
    expect(pgResults.messages.map((m) => (m as UIMessage).id)).toEqual(["n1"]);
    expect(pgResults.guardedReject).toBe(false);
    expect(pgResults.appended).toBe(true);
  }, 30_000);
});

describe("searchMcpToolIndex: tsvector vs FTS5 ranking oracle", () => {
  async function runSearch(q: string) {
    const rows = await searchMcpToolIndex({ organizationId: "o1", query: q });
    return rows.map((r) => r.id);
  }

  it("returns the same ordered ids for a term-frequency query", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedMcpPg();
    const pgOrder = await runSearch("create issue");

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedMcpSqlite(raw);
    const d1Order = await runSearch("create issue");

    // t1 (short doc, both terms) must outrank t2 (long doc) on both;
    // t3/t4 must not appear.
    expect(pgOrder).toEqual(["t1", "t2"]);
    expect(d1Order).toEqual(pgOrder);
  }, 30_000);

  it("returns the same set for a single-term query", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedMcpPg();
    const pgOrder = await runSearch("pull requests");

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedMcpSqlite(raw);
    const d1Order = await runSearch("pull requests");

    expect(pgOrder).toEqual(["t3"]);
    expect(d1Order).toEqual(pgOrder);
  }, 30_000);

  it("falls back to name ordering when no query is given", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedMcpPg();
    const pgOrder = await runSearch("");

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedMcpSqlite(raw);
    const d1Order = await runSearch("");

    // runtime_tool_name asc: srv_create_full_ticket < srv_create_issue <
    // srv_delete_branch < srv_list_prs.
    expect(pgOrder).toEqual(["t2", "t1", "t4", "t3"]);
    expect(d1Order).toEqual(pgOrder);
  }, 30_000);
});

// scratch tables for the dialect helpers: pg jsonb column vs sqlite text.
const oracleJsonPg = pgTable("oracle_json", {
  id: pgText("id").primaryKey(),
  arr: jsonb("arr").notNull(),
  name: pgText("name").notNull(),
});
const oracleJsonSqlite = sqliteTable("oracle_json", {
  id: sqliteText("id").primaryKey(),
  arr: sqliteText("arr").notNull(),
  name: sqliteText("name").notNull(),
});

const JSON_SEED = [
  { id: "r1", arr: [{ id: "keep", v: 1 }, "plain", 7], name: "Alpha Test" },
  { id: "r2", arr: [{ id: "m2", v: 2 }], name: "beta%percent" },
];

async function seedJsonPg() {
  for (const row of JSON_SEED) {
    await execPg(
      `insert into oracle_json (id, arr, name) values ('${row.id}', '${JSON.stringify(row.arr)}'::jsonb, '${row.name}')`
    );
  }
}

function seedJsonSqlite(raw: Database) {
  for (const row of JSON_SEED) {
    raw.exec(
      `INSERT INTO oracle_json (id, arr, name) VALUES ('${row.id}', '${JSON.stringify(row.arr)}', '${row.name.replaceAll("'", "''")}')`
    );
  }
}

describe("dialect-sql helpers: pg vs D1 oracle", () => {
  it("ilike matches case-insensitively incl. escaped wildcards", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedJsonPg();
    const pgRows = (
      await db.execute(
        sql`select id from oracle_json where ${ilikeDialect(db, oracleJsonPg.name, "%alpha test%")}`
      )
    ).rows;
    const pgEsc = (
      await db.execute(
        sql`select id from oracle_json where ${ilikeDialect(db, oracleJsonPg.name, "%beta\\%percent%")}`
      )
    ).rows;

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedJsonSqlite(raw);
    const d1Rows = await d1Db.all(
      sql`select id from oracle_json where ${ilikeDialect(db, oracleJsonSqlite.name, "%alpha test%")}`
    );
    const d1Esc = await d1Db.all(
      sql`select id from oracle_json where ${ilikeDialect(db, oracleJsonSqlite.name, "%beta\\%percent%")}`
    );

    expect(d1Rows).toEqual(pgRows);
    expect(pgRows).toEqual([{ id: "r1" }]);
    expect(d1Esc).toEqual(pgEsc);
    expect(pgEsc).toEqual([{ id: "r2" }]);
  }, 30_000);

  it("jsonArrayContainsEntry finds the same rows", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedJsonPg();
    const pgRows = (
      await db.execute(
        sql`select id from oracle_json where ${jsonArrayContainsEntry(db, oracleJsonPg.arr, "id", "m2")}`
      )
    ).rows;

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedJsonSqlite(raw);
    const d1Rows = await d1Db.all(
      sql`select id from oracle_json where ${jsonArrayContainsEntry(db, oracleJsonSqlite.arr, "id", "m2")}`
    );

    expect(d1Rows).toEqual(pgRows);
    expect(pgRows).toEqual([{ id: "r2" }]);
  }, 30_000);

  it("jsonArrayAppendDistinctCase appends only missing scalars", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedJsonPg();
    await db.execute(
      sql`update oracle_json set arr = ${jsonArrayAppendDistinctCase(db, oracleJsonPg.arr, "blog")} where id = 'r1'`
    );
    await db.execute(
      sql`update oracle_json set arr = ${jsonArrayAppendDistinctCase(db, oracleJsonPg.arr, "plain")} where id = 'r1'`
    );
    const pgRows = (
      await db.execute(sql`select arr from oracle_json where id = 'r1'`)
    ).rows;

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedJsonSqlite(raw);
    await d1Db.run(
      sql`update oracle_json set arr = ${jsonArrayAppendDistinctCase(db, oracleJsonSqlite.arr, "blog")} where id = 'r1'`
    );
    await d1Db.run(
      sql`update oracle_json set arr = ${jsonArrayAppendDistinctCase(db, oracleJsonSqlite.arr, "plain")} where id = 'r1'`
    );
    const d1Rows = await d1Db.all(
      sql`select arr from oracle_json where id = 'r1'`
    );

    const pgArr = (pgRows[0] as { arr: unknown[] }).arr;
    const d1Arr = JSON.parse((d1Rows[0] as { arr: string }).arr);
    // 'blog' appended once; 'plain' already present -> unchanged tail.
    expect(d1Arr).toEqual(pgArr);
    expect(pgArr).toEqual([{ id: "keep", v: 1 }, "plain", 7, "blog"]);
  }, 30_000);

  it("jsonArrayAppendAll concatenates arrays with verbatim elements", async () => {
    const extra = JSON.stringify([{ id: "new", v: 9 }, "tail"]);
    usePg();
    await execPg(PG_DDL);
    await seedJsonPg();
    await db.execute(
      sql`update oracle_json set arr = ${jsonArrayAppendAll(db, oracleJsonPg.arr, extra)} where id = 'r2'`
    );
    const pgRows = (
      await db.execute(sql`select arr from oracle_json where id = 'r2'`)
    ).rows;

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedJsonSqlite(raw);
    await d1Db.run(
      sql`update oracle_json set arr = ${jsonArrayAppendAll(db, oracleJsonSqlite.arr, extra)} where id = 'r2'`
    );
    const d1Rows = await d1Db.all(
      sql`select arr from oracle_json where id = 'r2'`
    );

    const pgArr = (pgRows[0] as { arr: unknown[] }).arr;
    const d1Arr = JSON.parse((d1Rows[0] as { arr: string }).arr);
    // Elements must land verbatim (objects as objects, not JSON strings).
    expect(d1Arr).toEqual(pgArr);
    expect(pgArr).toEqual([{ id: "m2", v: 2 }, { id: "new", v: 9 }, "tail"]);
  }, 30_000);
});

// meta.notraManual is stored as a JSON boolean. SQLite json_extract unwraps
// it to integer 1/0 (never text 'true'/'false'), so the flag compare goes
// through jsonBoolEq — a text compare never matches on D1, silently keeping
// manual tools through sweeps and deletes.
describe("mcp manual-tool flag: pg vs D1 oracle", () => {
  const MANUAL_SEED = [
    { id: "m-manual", meta: { notraManual: true } as unknown },
    { id: "m-auto", meta: null as unknown },
    { id: "m-false", meta: { notraManual: false } as unknown },
  ];

  async function seedManualPg() {
    await execPg(
      `insert into mcp_server_integrations (id, organization_id, name, url, resource_type)
       values ('int1', 'o1', 'Store', 'https://x.example/sse', 'store_listing')`
    );
    for (const t of MANUAL_SEED) {
      const meta =
        t.meta === null ? "null" : `'${JSON.stringify(t.meta)}'::jsonb`;
      await execPg(
        `insert into mcp_tool_index
          (id, organization_id, server_integration_id, server_tool_name,
           runtime_tool_name, input_schema, meta, schema_hash, search_text)
         values ('${t.id}', 'o1', 'int1', '${t.id}', '${t.id}',
           '{}'::jsonb, ${meta}, 'h', '${t.id}')`
      );
    }
  }

  function seedManualSqlite(raw: Database) {
    raw.exec(
      `INSERT INTO mcp_server_integrations (id, organization_id, name, url, resource_type)
       VALUES ('int1', 'o1', 'Store', 'https://x.example/sse', 'store_listing')`
    );
    for (const t of MANUAL_SEED) {
      const meta = t.meta === null ? "null" : `'${JSON.stringify(t.meta)}'`;
      raw.exec(
        `INSERT INTO mcp_tool_index
          (id, organization_id, server_integration_id, server_tool_name,
           runtime_tool_name, input_schema, meta, schema_hash, search_text,
           created_at, updated_at, last_indexed_at)
         VALUES ('${t.id}', 'o1', 'int1', '${t.id}', '${t.id}',
           '{}', ${meta}, 'h', '${t.id}', 1000, 1000, 1000)`
      );
    }
  }

  it("jsonBoolEq selects the manual rows identically on both backends", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedManualPg();
    const pgYes = (
      await db.execute(
        sql`select id from mcp_tool_index where ${jsonBoolEq(db, mcpToolIndex.meta, "notraManual", true)} order by id`
      )
    ).rows;
    const pgNo = (
      await db.execute(
        sql`select id from mcp_tool_index where ${not(jsonBoolEq(db, mcpToolIndex.meta, "notraManual", true))} order by id`
      )
    ).rows;

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedManualSqlite(raw);
    const d1Yes = await d1Db.all(
      sql`select id from mcp_tool_index where ${jsonBoolEq(db, mcpToolIndex.meta, "notraManual", true)} order by id`
    );
    const d1No = await d1Db.all(
      sql`select id from mcp_tool_index where ${not(jsonBoolEq(db, mcpToolIndex.meta, "notraManual", true))} order by id`
    );

    expect(d1Yes).toEqual(pgYes);
    expect(pgYes).toEqual([{ id: "m-manual" }]);
    expect(d1No).toEqual(pgNo);
    expect(pgNo).toEqual([{ id: "m-auto" }, { id: "m-false" }]);
  }, 30_000);

  it("updateMcpToolActionPhrases removes manual tools on both backends", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedManualPg();
    const pgRemoved = await updateMcpToolActionPhrases({
      organizationId: "o1",
      integrationId: "int1",
      manualToolNames: [],
      updates: [],
    });

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedManualSqlite(raw);
    const d1Removed = await updateMcpToolActionPhrases({
      organizationId: "o1",
      integrationId: "int1",
      manualToolNames: [],
      updates: [],
    });
    const d1Left = await d1Db.all(
      sql`select id from mcp_tool_index order by id`
    );

    expect(d1Removed).toEqual(pgRemoved);
    expect(pgRemoved).toBe(1);
    expect(d1Left).toEqual([{ id: "m-auto" }, { id: "m-false" }]);
  }, 30_000);
});

// Content publication has three writers. On pg main serialized them via a
// pull-request advisory lock plus post/publication FOR UPDATE row locks; the
// D1 port must cover the same pairs with leases: record/close share the PR
// key, and all three must share the post key or a repair can interleave with
// a record or a close. Holding a lease and observing the other call block
// proves they are in the same key space.
describe("content-publication lease keys", () => {
  const PUB = {
    id: "pub1",
    organizationId: "o1",
    postId: "post1",
    repositoryId: "repo1",
    owner: "acme",
    repo: "site",
    path: "posts/p.md",
    branch: "content/p",
    pullRequestNumber: 5,
    pullRequestUrl: "https://x/pr/5",
    headSha: "h1",
    status: "open",
  };
  const POST_KEY = `content-publication:post:${PUB.postId}`;
  // pullRequestLockKey lowercases "owner/repo".
  const PR_KEY = `content-publication:${PUB.owner}/${PUB.repo}#${PUB.pullRequestNumber}`;

  const RECORD_PARAMS = {
    organizationId: PUB.organizationId,
    postId: PUB.postId,
    repositoryId: PUB.repositoryId,
    owner: PUB.owner,
    repo: PUB.repo,
    path: PUB.path,
    branch: PUB.branch,
    pullRequestNumber: PUB.pullRequestNumber,
    pullRequestUrl: PUB.pullRequestUrl,
    headSha: "h1",
  };

  const REPAIR = {
    organizationId: PUB.organizationId,
    publicationId: PUB.id,
    postId: PUB.postId,
    baselineHeadSha: "h1",
    expectedHeadSha: "h1",
    commitSha: "h2",
    branch: PUB.branch,
    markdown: "# updated",
  };

  function seedPubSqlite(raw: Database) {
    raw.exec(
      `INSERT INTO posts (id, organization_id, title, content, markdown)
       VALUES ('${PUB.postId}', '${PUB.organizationId}', 't', 'c', 'm')`
    );
    raw.exec(
      `INSERT INTO content_publications
        (id, organization_id, post_id, repository_id, owner, repo, path,
         branch, pull_request_number, pull_request_url, head_sha, status,
         created_at, updated_at)
       VALUES ('${PUB.id}', '${PUB.organizationId}', '${PUB.postId}',
         '${PUB.repositoryId}', '${PUB.owner}', '${PUB.repo}', '${PUB.path}',
         '${PUB.branch}', ${PUB.pullRequestNumber}, '${PUB.pullRequestUrl}',
         '${PUB.headSha}', 'open', 1000, 1000)`
    );
  }

  async function seedPubPg() {
    await execPg(
      `insert into posts (id, organization_id, title, content, markdown)
       values ('${PUB.postId}', '${PUB.organizationId}', 't', 'c', 'm')`
    );
    await execPg(
      `insert into content_publications
        (id, organization_id, post_id, repository_id, owner, repo, path,
         branch, pull_request_number, pull_request_url, head_sha, status)
       values ('${PUB.id}', '${PUB.organizationId}', '${PUB.postId}',
         '${PUB.repositoryId}', '${PUB.owner}', '${PUB.repo}', '${PUB.path}',
         '${PUB.branch}', ${PUB.pullRequestNumber}, '${PUB.pullRequestUrl}',
         '${PUB.headSha}', 'open')`
    );
  }

  /** Resolves "pending" when `p` is still unsettled after `ms`. */
  async function outcome(p: Promise<unknown>, ms = 300) {
    return await Promise.race([
      p.then(
        () => "resolved",
        (e) => `rejected:${e instanceof Error ? e.message : String(e)}`
      ),
      new Promise((r) => setTimeout(() => r("pending"), ms)),
    ]);
  }

  it("recordContentPublication waits on the post lease", async () => {
    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedPubSqlite(raw);
    let pending: Promise<unknown> | undefined;
    await withSerialized(db, POST_KEY, async () => {
      pending = recordContentPublication(
        RECORD_PARAMS,
        new Date().toISOString()
      );
      expect(await outcome(pending)).toBe("pending");
    });
    await pending;
  }, 30_000);

  it("closeContentPublicationForPullRequest waits on the post lease", async () => {
    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedPubSqlite(raw);
    let pending: Promise<unknown> | undefined;
    await withSerialized(db, POST_KEY, async () => {
      pending = closeContentPublicationForPullRequest({
        owner: PUB.owner,
        repo: PUB.repo,
        pullRequestNumber: PUB.pullRequestNumber,
        merged: true,
      });
      expect(await outcome(pending)).toBe("pending");
    });
    expect(await pending).toBe(1);
  }, 30_000);

  it("syncContentPublication waits on the post lease", async () => {
    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedPubSqlite(raw);
    let pending: Promise<unknown> | undefined;
    await withSerialized(db, POST_KEY, async () => {
      pending = syncContentPublication(REPAIR, async () => true);
      expect(await outcome(pending)).toBe("pending");
    });
    const synced = (await pending) as { status: string };
    expect(synced.status).toBe("synchronized");
  }, 30_000);

  it("record and close wait on the pull-request lease", async () => {
    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedPubSqlite(raw);
    let recording: Promise<unknown> | undefined;
    await withSerialized(db, PR_KEY, async () => {
      recording = recordContentPublication(
        RECORD_PARAMS,
        new Date().toISOString()
      );
      expect(await outcome(recording)).toBe("pending");
    });
    await recording;

    let closing: Promise<unknown> | undefined;
    await withSerialized(db, PR_KEY, async () => {
      closing = closeContentPublicationForPullRequest({
        owner: PUB.owner,
        repo: PUB.repo,
        pullRequestNumber: PUB.pullRequestNumber,
        merged: true,
      });
      expect(await outcome(closing)).toBe("pending");
    });
    await closing;
  }, 30_000);

  it("record + sync + close run on pg with the restored row locks", async () => {
    usePg();
    await execPg(PG_DDL);
    await seedPubPg();

    const recorded = await recordContentPublication(
      RECORD_PARAMS,
      new Date().toISOString()
    );
    expect(recorded?.postId).toBe(PUB.postId);

    const synced = await syncContentPublication(REPAIR, async () => true);
    expect(synced.status).toBe("synchronized");

    const closed = await closeContentPublicationForPullRequest({
      owner: PUB.owner,
      repo: PUB.repo,
      pullRequestNumber: PUB.pullRequestNumber,
      merged: true,
    });
    expect(closed).toBe(1);

    const pub = (
      await db.execute(
        sql`select status, head_sha from content_publications where id = 'pub1'`
      )
    ).rows[0] as { status: string; head_sha: string };
    expect(pub.status).toBe("merged");
    expect(pub.head_sha).toBe("h2");
  }, 30_000);
});

afterAll(() => {
  clearD1Binding();
});
