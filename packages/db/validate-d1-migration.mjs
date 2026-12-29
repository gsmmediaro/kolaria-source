import { Database } from "bun:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dir = "migrations-d1";
const file = readdirSync(dir).find((f) => f.endsWith(".sql"));
const sql = readFileSync(join(dir, file), "utf8");
const stmts = sql
  .split("--> statement-breakpoint")
  .map((s) => s.trim())
  .filter(Boolean);

const db = new Database(":memory:");
let ok = 0;
const errors = [];
for (const s of stmts) {
  try {
    db.exec(s);
  } catch (e) {
    errors.push(String(e.message).slice(0, 100));
  }
  ok++;
}
console.log(`statements: ${ok}, errors: ${errors.length}`);
for (const e of errors.slice(0, 10)) {
  console.log("  ERR:", e);
}
const t = db
  .query("select count(*) c from sqlite_master where type='table'")
  .get();
console.log("tables:", t.c);
// sanity: brand_references has row_version
const cols = db
  .prepare("select name from pragma_table_info('brand_references')")
  .all()
  .map((r) => r.name);
console.log("brand_references has row_version:", cols.includes("row_version"));
