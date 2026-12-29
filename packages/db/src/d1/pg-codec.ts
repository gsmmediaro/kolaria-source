/**
 * pg-wire -> sqlite-codec swap for the D1 client.
 *
 * Canonical D1 storage is the sqlite-schema form: epoch-ms integers for
 * timestamps, JSON text for arrays/jsonb, 0/1 for booleans (the same forms
 * the copy pipeline writes). Callers hold *pg* table and column objects,
 * though: left alone, drizzle encodes bound params through the pg column
 * mappers (ISO text, `{"a"}` literals) and decodes result fields the same
 * way (timestamps -> Invalid Date, booleans -> 0/1, text[] -> string).
 *
 * Rather than porting every callsite, this swaps each pg column that reaches
 * the D1 client for its same-named sqlite twin at the three places values
 * cross the boundary:
 *   insert/update/delete  -> the table argument (drives .values/.set encoders
 *                            and column defaults, including defaultNow())
 *   select/returning/from -> selected field objects (drives row decoding)
 *   dialect.sqlToQuery    -> Param encoders inside sql`` fragments (where/
 *                            join/eq/inArray/gte params on pg columns)
 * `db.query` needs nothing: the D1 client is already constructed with the
 * sqlite schema. The pg driver never sees this wrapper, so the Postgres
 * runtime stays byte-identical.
 *
 * Known gaps (documented, not handled):
 *   - raw sql`` params embedded without a column encoder (sql`${new Date()}`)
 *     bind the JS value as-is. Callers must use sql.param(v, col) or emit
 *     the stored form explicitly; same rule as before.
 *   - fields decoded through an aliased subquery column (sq.col where the
 *     underlying table is a Subquery, not a real table) keep the pg decoder.
 *     Ported D1 paths select sql fragments, not subquery column refs.
 */

import {
  Column,
  getTableColumns,
  getTableName,
  is,
  Param,
  SQL,
  Table,
} from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { SQLChunk } from "drizzle-orm/sql/sql";

// biome-ignore lint/performance/noNamespaceImport: Required for drizzle
import * as sqliteSchema from "../schema.sqlite";

const sqliteTableByName = new Map<string, Table>();
const sqliteColumnByName = new Map<string, Column>();

for (const entry of Object.values(sqliteSchema)) {
  if (!is(entry, Table)) {
    continue;
  }
  const tableName = getTableName(entry);
  sqliteTableByName.set(tableName, entry);
  for (const col of Object.values(getTableColumns(entry))) {
    sqliteColumnByName.set(`${tableName}.${col.name}`, col);
  }
}

function toSqliteTable<T>(table: T): T {
  if (!is(table, PgTable)) {
    return table;
  }
  return (sqliteTableByName.get(getTableName(table)) as T | undefined) ?? table;
}

function toSqliteColumn(col: Column): Column {
  if (!is(col, PgColumn)) {
    return col;
  }
  const table = col.table;
  if (!table || !is(table, Table)) {
    // Aliased or subquery column: no sqlite twin to look up.
    return col;
  }
  return sqliteColumnByName.get(`${getTableName(table)}.${col.name}`) ?? col;
}

type SelectedFields = Record<string, unknown>;

function translateFields<T>(fields: T): T {
  if (!fields || typeof fields !== "object") {
    return fields;
  }
  let changed = false;
  const out: SelectedFields = {};
  for (const [key, value] of Object.entries(fields as SelectedFields)) {
    let next = value;
    if (is(value, Column)) {
      next = toSqliteColumn(value);
    } else if (is(value, Table)) {
      // A whole-table field ({ settings: geoSettings }) adopts the table's
      // columns as the selection, same as a field-less select.
      next = toSqliteTable(value);
    }
    if (next !== value) {
      changed = true;
    }
    out[key] = next;
  }
  return (changed ? out : fields) as T;
}

/** Recursively clone an sql`` fragment, swapping pg-column Param encoders. */
function translateSql<T>(query: T): T {
  if (!is(query, SQL)) {
    return query;
  }
  let changed = false;
  const chunks = query.queryChunks.map((chunk) => {
    const next = translateChunk(chunk);
    if (next !== chunk) {
      changed = true;
    }
    return next;
  });
  return (changed ? new SQL(chunks as SQLChunk[]) : query) as T;
}

function translateChunk(chunk: unknown): unknown {
  // A bare Date interpolated into sql`` has no column encoder: the driver
  // binds it as-is, D1 rejects non-scalars. Fail at build time instead.
  if (chunk instanceof Date) {
    throw new Error(
      "[d1] raw Date param without a column encoder cannot be bound. " +
        "Emit epoch-ms (value.getTime()) or sql.param(value, column)."
    );
  }
  if (is(chunk, Param)) {
    const encoder = chunk.encoder;
    if (is(encoder, PgColumn)) {
      const next = toSqliteColumn(encoder);
      if (next !== encoder) {
        return new Param(chunk.value, next);
      }
      return chunk;
    }
    // A param without a column encoder binds the JS value as-is. A raw Date
    // cannot be stored canonically and D1's binder rejects non-scalars —
    // fail at build time instead of deep inside the driver.
    if (!is(encoder, Column) && chunk.value instanceof Date) {
      throw new Error(
        "[d1] raw Date param without a column encoder cannot be bound. " +
          "Emit epoch-ms (value.getTime()) or sql.param(value, column)."
      );
    }
    return chunk;
  }
  if (is(chunk, SQL.Aliased)) {
    const inner = translateSql(chunk.sql);
    return inner === chunk.sql
      ? chunk
      : new SQL.Aliased(inner, chunk.fieldAlias);
  }
  if (is(chunk, SQL)) {
    return translateSql(chunk);
  }
  if (Array.isArray(chunk)) {
    let changed = false;
    const out = chunk.map((item) => {
      const next = translateChunk(item);
      if (next !== item) {
        changed = true;
      }
      return next;
    });
    return changed ? out : chunk;
  }
  return chunk;
}

type AnyBuilder = Record<string, unknown>;
type AnyFn = (...args: unknown[]) => unknown;

function patchMethod(
  obj: AnyBuilder,
  name: string,
  translate: (arg: unknown) => unknown
) {
  const orig = (obj[name] as AnyFn).bind(obj) as (...a: unknown[]) => unknown;
  obj[name] = (...args: unknown[]) => orig(...args.map((a) => translate(a)));
}

/**
 * Swap pg tables/columns/params for sqlite equivalents on a D1 client.
 * Mutates the client in place; call once inside createD1Db.
 */
export function applyPgCodec<TSchema extends Record<string, unknown>>(
  client: DrizzleD1Database<TSchema>
): void {
  const db = client as unknown as Record<string, unknown>;

  // .from(pgTable) without explicit fields adopts the table's columns as
  // the selection — translate the table so decoding is sqlite-native too.
  // from() returns a NEW builder, so the join methods must be patched on
  // its result: a field-less select with .join(pgTable, ...) likewise
  // adopts the joined table's columns, which untranslated decode sqlite
  // rows through pg mappers.
  const patchSelect = (builder: AnyBuilder): AnyBuilder => {
    const origFrom = (builder.from as AnyFn).bind(builder);
    builder.from = (source: unknown) => {
      const next = origFrom(toSqliteTable(source)) as AnyBuilder;
      for (const join of [
        "innerJoin",
        "leftJoin",
        "rightJoin",
        "fullJoin",
        "crossJoin",
      ]) {
        if (typeof next[join] === "function") {
          patchMethod(next, join, toSqliteTable);
        }
      }
      return next;
    };
    return builder;
  };

  const origSelect = db.select as AnyFn;
  db.select = (fields?: SelectedFields) =>
    patchSelect(origSelect.call(client, translateFields(fields)) as AnyBuilder);

  const origSelectDistinct = db.selectDistinct as AnyFn | undefined;
  if (typeof origSelectDistinct === "function") {
    db.selectDistinct = (fields?: SelectedFields) =>
      patchSelect(
        origSelectDistinct.call(client, translateFields(fields)) as AnyBuilder
      );
  }

  // insert/update return builder stages: .returning exists only on the
  // executable produced by .values()/.set() (and .select()/.default() for
  // insert). db.delete() returns the executable directly.
  const wrapReturning = (builder: AnyBuilder): AnyBuilder => {
    if (typeof builder.returning === "function") {
      patchMethod(builder, "returning", translateFields);
    }
    return builder;
  };
  const chainWrap = (builder: AnyBuilder, steps: string[]): AnyBuilder => {
    for (const step of steps) {
      const orig = builder[step] as AnyFn | undefined;
      if (typeof orig !== "function") {
        continue;
      }
      builder[step] = (...args: unknown[]) =>
        wrapReturning(orig.apply(builder, args) as AnyBuilder);
    }
    return builder;
  };

  const origInsert = db.insert as AnyFn;
  db.insert = (table: unknown) =>
    chainWrap(origInsert.call(client, toSqliteTable(table)) as AnyBuilder, [
      "values",
      "select",
      "default",
    ]);

  const origUpdate = db.update as AnyFn;
  db.update = (table: unknown) =>
    chainWrap(origUpdate.call(client, toSqliteTable(table)) as AnyBuilder, [
      "set",
    ]);

  const origDelete = db.delete as AnyFn;
  db.delete = (table: unknown) =>
    wrapReturning(origDelete.call(client, toSqliteTable(table)) as AnyBuilder);

  // where()/on()/eq()/inArray() fragments carry Param encoders built from pg
  // columns. sqlToQuery is the single funnel for every execution path
  // (selects, writes, raw db.all, batch entries), so swapping encoders there
  // covers all of them — including placeholder params encoded at exec time.
  const dialect = db.dialect as {
    sqlToQuery: (query: SQL, invokeSource?: string) => unknown;
  };
  const origToQuery = dialect.sqlToQuery.bind(dialect);
  dialect.sqlToQuery = (query: SQL, invokeSource?: string) =>
    origToQuery(translateSql(query), invokeSource);
}
