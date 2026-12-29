/**
 * Generates src/schema.sqlite.ts from src/schema.ts (pg-core -> sqlite-core).
 * Mechanical dialect transform for the D1 migration. Run:
 *   bun run src/scripts/gen-sqlite-schema.ts > src/schema.sqlite.ts
 * Review the diff each time; the output is committed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = resolve(__dirname, "..", "schema.ts");
const OUT = resolve(__dirname, "..", "schema.sqlite.ts");

let s = readFileSync(SRC, "utf8");

// --- imports -------------------------------------------------------------
s = s.replace(
  /import \{ relations, sql \} from "drizzle-orm";\s*\nimport \{[\s\S]*?\} from "drizzle-orm\/pg-core";/,
  `import { desc, relations, sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
`
);

// --- pgEnum("name", [values]) -> text column factory returning text().$type ---
// Emit a const EnumName = (col: string) => text(col, { enum: [...] }) per enum,
// but drizzle sqlite has no enum param; use text + .$type union. Simplest
// faithful mapping: text column with the literal-union type preserved.
const enumRe =
  /export const (\w+Enum) = pgEnum\(\s*"([^"]+)",\s*\[([\s\S]*?)\]\s*\);/g;
const enums: { name: string; sqlName: string; values: string[] }[] = [];
s = s.replace(enumRe, (_m, name, sqlName, body) => {
  const values = [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  enums.push({ name, sqlName, values });
  const union = values.map((v) => `"${v}"`).join(" | ");
  return `const ${name} = (column: string) =>
  text(column).$type<${union}>();
const ${name}Array = (column: string) =>
  text(column, { mode: "json" }).$type<(${union})[]>();`;
});

// --- table builder -------------------------------------------------------
s = s.replace(/\bpgTable\b/g, "sqliteTable");

// jsonb("x") -> text("x", { mode: "json" }) ; keep .$type<T>() if present after.
s = s.replace(/\bjsonb\(("[^"]+")\)/g, 'text($1, { mode: "json" })');

// text("x").array() -> text("x", { mode: "json" }).$type<string[]>()
// text("x").array() including multi-line `text("x")\n.array()` ->
// text("x", { mode: "json" }).$type<string[]>()
s = s.replace(
  /\btext\(("[^"]+")\)\s*\.array\(\)/g,
  'text($1, { mode: "json" }).$type<string[]>()'
);

// enum-factory column .array() (possibly multi-line) -> typed JSON text column.
// e.g. applicablePlatformEnum("x")\n.array() -> applicablePlatformEnumArray("x")
s = s.replace(
  /(\w+Enum)\(("[^"]+")\)\s*\.array\(\)/g,
  (_m, enumName, col) => `${enumName}Array(${col})`
);

// timestamp("x") -> integer("x", { mode: "timestamp_ms" })
s = s.replace(
  /\btimestamp\(("[^"]+")\)/g,
  'integer($1, { mode: "timestamp_ms" })'
);

// boolean("x") -> integer("x", { mode: "boolean" })
s = s.replace(/\bboolean\(("[^"]+")\)/g, 'integer($1, { mode: "boolean" })');

// real("x") stays real("x") in sqlite-core. No change needed.

// pg index sort expressions in sqlite .on() take columns or sql of raw names.
// table.x.desc() inside .on() cannot reference `table`; emit sql`"col" DESC`.
// .desc().nullsLast() -> sql`"col" DESC NULLS LAST`.
const snake = (prop: string) =>
  prop.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
// SQLite orders NULLs last in DESC by default, so DESC already gives NULLS LAST.
s = s.replace(
  /table\.(\w+)\.desc\(\)\.nullsLast\(\)/g,
  (_m, prop) => `sql\`"${snake(prop)}" DESC\``
);
s = s.replace(
  /table\.(\w+)\.desc\(\)/g,
  (_m, prop) => `sql\`"${snake(prop)}" DESC\``
);

// --- pg-specific table extras ---------------------------------------------
// Drop the GIN tsvector index (no FTS in plain sqlite-table builder; replaced by
// an FTS5 virtual table created in the D1 migration SQL).
s = s.replace(
  /\s*index\("mcpToolIndex_searchText_gin_idx"\)\.using\(\s*"gin",\s*sql`to_tsvector\('english', \$\{table\.searchText\}\)`\s*\),?/g,
  "\n"
);

// Drop all remaining GIN/GIST index definitions (sqlite has neither). These
// covered jsonb-array containment and FTS; replaced by app-side filtering or
// FTS5, reviewed per-callsite in Phase 2.
s = s.replace(/\s*index\("[^"]+"\)\.using\(\s*"(gin|gist)"[^)]*\),?/g, "\n");

// num_nonnulls(a, b) = 1 -> ((a IS NOT NULL) + (b IS NOT NULL)) = 1
// Use a replacer fn so ${...} / $& are not treated as special patterns.
s = s.replace(
  /num_nonnulls\(\$\{table\.(\w+)\},\s*\$\{table\.(\w+)\}\)\s*=\s*1/g,
  (_m, a, b) =>
    `((\${table.${a}} IS NOT NULL) + (\${table.${b}} IS NOT NULL)) = 1`
);

// ARRAY[...]::type defaults -> JSON literal default.
s = s.replace(/sql`ARRAY\[(['\w",\s-]*)\]::[\w_]+(\[\])?`/g, (_m, inner) => {
  const items = inner
    .split(",")
    .map((t: string) => t.trim())
    .filter(Boolean)
    .map((t: string) => t.replace(/^'|'$/g, ""));
  return `sql\`'${JSON.stringify(items)}'\``;
});

// 'literal'::jsonb -> 'literal'  (sqlite text default)
s = s.replace(/'(\{[^`]*?\}|\[[^`]*?\])'::jsonb/g, "'$1'");

const banner = `// GENERATED FILE. Do not edit by hand.
// Source: ./schema.ts (PostgreSQL). Regenerate with:
//   bun run src/scripts/gen-sqlite-schema.ts
// D1/SQLite dialect port. See reports/kolaria-d1-plan.md for the mapping.

`;

s = s.replace(/^\/\/ biome-ignore[^\n]*\n/m, "");

writeFileSync(OUT, banner + s, "utf8");
console.log(`wrote ${OUT}`);
console.log(`enums converted: ${enums.length}`);
enums.forEach((e) => console.log(`  ${e.name} (${e.values.length} values)`));
