import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

import { isD1 } from "../d1/exec";

/**
 * Dialect-portable SQL fragments. Each helper emits the SAME Postgres text
 * the callsite already had when `database` is Postgres, and the SQLite
 * equivalent on a Cloudflare D1 binding (see `isD1` in ../d1/exec). The pg
 * side must stay byte-identical until cutover; only the D1 arm is new SQL.
 *
 * Fragments already identical on both backends stay inline at the callsite:
 * `col ->> 'key'` (SQLite 3.38+), `count(*) filter (where c)` (SQLite 3.30+),
 * `coalesce`, `in (...)` lists, `excluded.col` upsert refs, `.returning()`.
 *
 * SQLite json quirks these helpers work around:
 * - `json_each(...).value` returns scalars as unquoted text (`plain`, `7`);
 *   every json function (`->>`, `json_extract`, `json_type`) reparses it and
 *   throws `malformed JSON` on scalars. Guard element probes with the pure
 *   text op `e.value glob '{*'` inside a CASE (SQLite `AND` does not
 *   short-circuit). Plain `e.value = ?` equality never reparses and is safe.
 * - `json_each.value` keeps the JSON subtype through `json_group_array` in a
 *   single SELECT, but a UNION subquery drops it (objects come back quoted
 *   strings). Append therefore uses `json_insert(col, '$[#]', json(?), ...)`
 *   with each element bound as `JSON.stringify(element)`.
 */

/**
 * pg `col ilike ?` vs sqlite `lower(col) like lower(?) escape '\'`.
 * The sqlite arm keeps pg's default backslash escape explicit because SQLite
 * LIKE has no default escape character.
 */
export function ilike(
  database: unknown,
  column: SQLWrapper,
  pattern: string
): SQL {
  return isD1(database)
    ? sql`lower(${column}) like lower(${pattern}) escape '\\'`
    : sql`${column} ilike ${pattern}`;
}

/**
 * pg `left(col, n)` vs sqlite `substr(col, 1, n)`. Both return the first
 * `length` characters; sqlite has no `left()`.
 */
export function strLeft(
  database: unknown,
  column: SQLWrapper,
  length: number
): SQL {
  return isD1(database)
    ? sql`substr(${column}, 1, ${length})`
    : sql`left(${column}, ${length})`;
}

/**
 * True when `column` (a JSON array) contains scalar `value` (string or
 * number). pg: `col @> '["v"]'::jsonb`. sqlite: `e.value = ?` text equality,
 * which never reparses element values. Object elements must be probed with
 * jsonArrayContainsEntry instead.
 */
export function jsonArrayContains(
  database: unknown,
  column: SQLWrapper,
  value: string | number
): SQL {
  return isD1(database)
    ? sql`exists (select 1 from json_each(${column}) je where je.value = ${value})`
    : sql`${column} @> ${JSON.stringify([value])}::jsonb`;
}

/**
 * Element-level probe, sqlite only: `element` is a `json_each` row value (or
 * any JSON text). Evaluates to `element ->> '$.key' = value` when `element`
 * is a JSON object, else false. The `glob '{*'` guard keeps json functions
 * off unquoted scalar elements, which they cannot parse. Bound `->>` path
 * params are supported by SQLite 3.38+.
 */
export function jsonArrayEntryEquals(
  element: SQLWrapper,
  key: string,
  value: string | number
): SQL {
  const path = `$.${key}`;
  return sql`case when ${element} glob '{*' then (${element} ->> ${path}) = ${value} else 0 end`;
}

/**
 * True when `column` (a JSON array) holds an object element with
 * `{ key: <scalar value> }`. Matches `col @> '[{"key":"v"}]'::jsonb` for a
 * single scalar key. (pg containment is subset match; with one key the
 * subset check is exactly `elem.key = v`.)
 */
export function jsonArrayContainsEntry(
  database: unknown,
  column: SQLWrapper,
  key: string,
  value: string | number
): SQL {
  return isD1(database)
    ? sql`exists (select 1 from json_each(${column}) je where ${jsonArrayEntryEquals(sql`je.value`, key, value)})`
    : sql`${column} @> ${JSON.stringify([{ [key]: value }])}::jsonb`;
}

/**
 * JSON-object boolean flag compare: `coalesce(col ->> 'key', 'x') = 'bool'`
 * on pg. On sqlite `json_extract` unwraps JSON true/false to INTEGER 1/0 —
 * it never returns text 'true'/'false' — so the compare must be against the
 * integer. A missing key coalesces to `!value`, matching the pg side's
 * `coalesce(..., '<not value>')`.
 */
export function jsonBoolEq(
  database: unknown,
  column: SQLWrapper,
  key: string,
  value: boolean
): SQL {
  const path = `$.${key}`;
  return isD1(database)
    ? sql`coalesce(json_extract(${column}, ${path}), ${value ? 0 : 1}) = ${value ? 1 : 0}`
    : sql`coalesce(${column} ->> ${key}, ${value ? "false" : "true"}) = ${value ? "true" : "false"}`;
}

/**
 * CASE expression: append scalar `value` to `column` (a JSON array) only when
 * absent. Same CASE the pg callsites already emit:
 * `col @> '["v"]' ? col : col || '["v"]'::jsonb`.
 */
export function jsonArrayAppendDistinctCase(
  database: unknown,
  column: SQLWrapper,
  value: string
): SQL {
  return isD1(database)
    ? sql`CASE
        WHEN EXISTS (SELECT 1 FROM json_each(${column}) je WHERE je.value = ${value}) THEN ${column}
        ELSE json_insert(${column}, '$[#]', ${value})
      END`
    : sql`CASE
        WHEN ${column} @> ${JSON.stringify([value])}::jsonb THEN ${column}
        ELSE ${column} || ${JSON.stringify([value])}::jsonb
      END`;
}

/**
 * Append every element of `jsonArray` (JSON array text) to `column` (a JSON
 * array). pg `col || '[...]'::jsonb`; sqlite `json_insert` with each element
 * bound as `json(?)`, which keeps objects as objects and scalars as scalars.
 * An empty array is a no-op (`column` unchanged), matching `|| '[]'::jsonb`.
 */
export function jsonArrayAppendAll(
  database: unknown,
  column: SQLWrapper,
  jsonArray: string
): SQL {
  if (isD1(database)) {
    const elements = JSON.parse(jsonArray) as unknown[];
    if (!Array.isArray(elements) || elements.length === 0) {
      return sql`${column}`;
    }
    const parts = elements.flatMap((element) => [
      sql`'$[#]'`,
      sql`json(${JSON.stringify(element)})`,
    ]);
    return sql`json_insert(${column}, ${sql.join(parts, sql`, `)})`;
  }
  return sql`${column} || ${jsonArray}::jsonb`;
}

/**
 * Shallow top-level merge of `jsonObject` (JSON object text) into `column`
 * (a JSON object) when every patch value is a scalar — pg `||` replaces each
 * top-level key, and `json_patch` behaves identically for scalars. Callers
 * with nested-object patches must use json_set per key instead (pg `||`
 * replaces a nested value wholesale; json_patch would deep-merge it).
 */
export function jsonObjectMerge(
  database: unknown,
  column: SQLWrapper,
  jsonObject: string
): SQL {
  return isD1(database)
    ? sql`json_patch(${column}, ${jsonObject})`
    : sql`${column} || ${jsonObject}::jsonb`;
}
