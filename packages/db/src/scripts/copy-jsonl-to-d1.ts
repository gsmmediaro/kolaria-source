/**
 * Dry-run / cutover runner for Postgres -> D1 copy over a JSONL source.
 *
 * The Railway Postgres has no public TCP proxy, so a live `pg` connection is
 * impossible without infra changes. Instead the data leaves the database via
 * `railway ssh` into the Postgres container:
 *
 *   psql -U postgres -d railway -Atf - <<'SQL' > dumps/users.jsonl
 *   select row_to_json(t) from "users" t;
 *   SQL
 *   psql ... -Atf - <<'SQL' > coltypes.txt
 *   select table_name, column_name, data_type, udt_name
 *     from information_schema.columns
 *    where table_schema='public' order by table_name, ordinal_position;
 *   SQL
 *
 * This script then:
 *   emit   — transforms each `<table>.jsonl` into INSERT .sql files (per
 *            table, chunked) + an `expected.json` manifest of row counts and
 *            content checksums (no row data is stored).
 *   load   — runs `wrangler d1 execute <db> --remote --file <f>` per chunk.
 *   verify — pages `SELECT *` back out of D1 and compares row count +
 *            checksum against the manifest.
 *
 * Usage:
 *   bun run src/scripts/copy-jsonl-to-d1.ts emit --dumps <dir> --coltypes <file> --out <dir>
 *   bun run src/scripts/copy-jsonl-to-d1.ts load --out <dir> --db <d1-name>
 *   bun run src/scripts/copy-jsonl-to-d1.ts verify --out <dir> --db <d1-name>
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  COPY_ORDER,
  checksum,
  sqlLiteral,
  toSqliteTyped,
} from "./copy-pg-to-d1";

type ColTypes = Record<string, { name: string; type: string }[]>;

type TableExpectation = { rows: number; checksum: string };

type Manifest = {
  createdAt: string;
  tables: Record<string, TableExpectation>;
};

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_STMT_BYTES = 400 * 1024;
const VERIFY_PAGE = 5000;

function parseColTypes(file: string): ColTypes {
  const out: ColTypes = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const parts = trimmed.split("|");
    const table = parts[0] ?? "";
    const column = parts[1] ?? "";
    const dataType = parts[2] ?? "";
    const list = out[table] ?? (out[table] = []);
    list.push({ name: column, type: dataType });
  }
  return out;
}

function transformDump(
  jsonlFile: string,
  cols: { name: string; type: string }[]
): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of readFileSync(jsonlFile, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const raw = JSON.parse(trimmed) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const c of cols) {
      out[c.name] = toSqliteTyped(raw[c.name], c.type);
    }
    rows.push(out);
  }
  return rows;
}

function insertStatements(
  table: string,
  cols: string[],
  rows: Record<string, unknown>[]
): string[] {
  const stmts: string[] = [];
  const colList = cols.map((c) => `"${c}"`).join(",");
  let buf: string[] = [];
  let bufBytes = 0;
  const flush = () => {
    if (buf.length === 0) {
      return;
    }
    stmts.push(
      `INSERT INTO "${table}" (${colList}) VALUES\n${buf.join(",\n")};`
    );
    buf = [];
    bufBytes = 0;
  };
  for (const r of rows) {
    const tuple = `(${cols.map((c) => sqlLiteral(r[c])).join(",")})`;
    if (bufBytes + tuple.length > MAX_STMT_BYTES && buf.length > 0) {
      flush();
    }
    buf.push(tuple);
    bufBytes += tuple.length;
  }
  flush();
  return stmts;
}

function writeSqlFiles(
  outDir: string,
  table: string,
  stmts: string[],
  fileIdx: number
): number {
  const files: string[] = [];
  let cur = "PRAGMA defer_foreign_keys = true;\n";
  for (const s of stmts) {
    if (cur.length + s.length > MAX_FILE_BYTES) {
      files.push(cur);
      cur = "PRAGMA defer_foreign_keys = true;\n";
    }
    cur += `${s}\n`;
  }
  files.push(cur);
  let idx = fileIdx;
  for (const content of files) {
    const name = `${String(idx).padStart(3, "0")}_${table}.sql`;
    writeFileSync(join(outDir, name), content);
    idx += 1;
  }
  return idx;
}

function arg(args: Record<string, string>, name: string): string {
  const v = args[name];
  if (!v || v === "true") {
    throw new Error(`missing required --${name}`);
  }
  return v;
}

function cmdEmit(args: Record<string, string>) {
  const dumpsDir = arg(args, "dumps");
  const outDir = arg(args, "out");
  const colTypes = parseColTypes(arg(args, "coltypes"));
  mkdirSync(outDir, { recursive: true });
  const manifest: Manifest = {
    createdAt: new Date().toISOString(),
    tables: {},
  };
  let fileIdx = 0;
  for (const table of COPY_ORDER) {
    const jsonl = join(dumpsDir, `${table}.jsonl`);
    if (!existsSync(jsonl)) {
      console.error(`WARN: no dump for ${table} (skipped)`);
      continue;
    }
    const cols = colTypes[table];
    if (!cols) {
      throw new Error(`no column types for ${table}`);
    }
    const rows = transformDump(jsonl, cols);
    manifest.tables[table] = { rows: rows.length, checksum: checksum(rows) };
    if (rows.length === 0) {
      continue;
    }
    const stmts = insertStatements(
      table,
      cols.map((c) => c.name),
      rows
    );
    fileIdx = writeSqlFiles(outDir, table, stmts, fileIdx);
  }
  writeFileSync(
    join(outDir, "expected.json"),
    JSON.stringify(manifest, null, 2)
  );
  const tables = Object.keys(manifest.tables);
  const totalRows = tables.reduce((n, t) => {
    const e = manifest.tables[t];
    return n + (e ? e.rows : 0);
  }, 0);
  console.log(
    `emit done: ${tables.length} tables, ${totalRows} rows, ${fileIdx} files`
  );
}

function wrangler(cmdArgs: string[]): {
  code: number;
  stdout: string;
  stderr: string;
} {
  const res = spawnSync("bunx", ["wrangler", ...cmdArgs], {
    encoding: "utf8" as const,
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    code: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function cmdLoad(args: Record<string, string>) {
  const outDir = arg(args, "out");
  const db = arg(args, "db");
  const files = readdirSync(outDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  let ok = 0;
  const started = Date.now();
  for (const f of files) {
    const t0 = Date.now();
    const r = wrangler([
      "d1",
      "execute",
      db,
      "--remote",
      "--json",
      "--file",
      join(outDir, f),
    ]);
    if (r.code !== 0 || !/"success"\s*:\s*true/.test(r.stdout)) {
      console.error(
        `FAIL ${f} code=${r.code} ${r.stderr.slice(0, 400)} ${r.stdout.slice(0, 400)}`
      );
      process.exitCode = 1;
      return;
    }
    const written =
      /"?(?:rows_written|Rows written)"?\s*[:=]\s*"?(\d+)"?/i.exec(
        r.stdout
      )?.[1] ?? "?";
    console.log(`OK ${f} rows_written=${written} ms=${Date.now() - t0}`);
    ok++;
  }
  console.log(
    `load done: ${ok}/${files.length} files in ${Date.now() - started}ms`
  );
}

function d1Select(db: string, table: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  let offset = 0;
  for (;;) {
    const r = wrangler([
      "d1",
      "execute",
      db,
      "--remote",
      "--json",
      "--command",
      `SELECT * FROM "${table}" LIMIT ${VERIFY_PAGE} OFFSET ${offset}`,
    ]);
    if (r.code !== 0) {
      throw new Error(`select ${table} failed: ${r.stderr.slice(0, 300)}`);
    }
    const parsed = JSON.parse(r.stdout) as {
      results?: Record<string, unknown>[];
    }[];
    const page = parsed[0]?.results ?? [];
    rows.push(...page);
    if (page.length < VERIFY_PAGE) {
      break;
    }
    offset += VERIFY_PAGE;
  }
  return rows;
}

function cmdVerify(args: Record<string, string>) {
  const outDir = arg(args, "out");
  const db = arg(args, "db");
  const manifest = JSON.parse(
    readFileSync(join(outDir, "expected.json"), "utf8")
  ) as Manifest;
  const report: Record<
    string,
    {
      pgRows: number;
      d1Rows: number;
      match: boolean;
      pgChecksum: string;
      d1Checksum: string;
    }
  > = {};
  let allOk = true;
  for (const [table, exp] of Object.entries(manifest.tables)) {
    const rows = d1Select(db, table);
    const d1Checksum = checksum(rows);
    const match = rows.length === exp.rows && d1Checksum === exp.checksum;
    report[table] = {
      pgRows: exp.rows,
      d1Rows: rows.length,
      match,
      pgChecksum: exp.checksum,
      d1Checksum,
    };
    if (!match) {
      allOk = false;
    }
  }
  writeFileSync(
    join(outDir, "verify-report.json"),
    JSON.stringify(report, null, 2)
  );
  const bad = Object.entries(report).filter(([, v]) => !v.match);
  console.log(
    `verify: ${Object.keys(report).length} tables, ${bad.length} mismatched`
  );
  for (const [t] of bad) {
    console.log(`  MISMATCH ${t}`);
  }
  if (!allOk) {
    process.exitCode = 1;
  }
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key?.startsWith("--")) {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[key.slice(2)] = next;
        i += 1;
      } else {
        out[key.slice(2)] = "true";
      }
    }
  }
  return out;
}

const [mode, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
if (mode === "emit") {
  cmdEmit(args);
} else if (mode === "load") {
  cmdLoad(args);
} else if (mode === "verify") {
  cmdVerify(args);
} else {
  console.error(
    "usage: copy-jsonl-to-d1.ts <emit|load|verify> --dumps|--out|--db|--coltypes ..."
  );
  process.exitCode = 2;
}
