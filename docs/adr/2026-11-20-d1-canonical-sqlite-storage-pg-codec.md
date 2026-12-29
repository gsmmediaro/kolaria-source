# Canonical SQLite storage on D1 via pg-column swap in createD1Db

- Date: 2026-11-20
- Related: `packages/db/src/d1/pg-codec.ts`, `packages/db/src/drizzle-d1.ts`, `packages/db/src/d1/pg-codec.test.ts`, `packages/db/src/schema.sqlite.ts`, `packages/db/src/scripts/copy-jsonl-to-d1.ts`

## Context

Kolaria is migrating from Railway Postgres to Cloudflare D1. Call sites keep
the pg table/column objects from `schema.ts`; the shared `db` proxy routes to
a drizzle-d1 client built from `schema.sqlite.ts`. One storage form must be
canonical on D1, or every query and every future write would have to
remember both.

## Constraints and evidence

A live probe (`createD1Db` over a bun:sqlite shim) showed what pg objects do
unmodified on D1:

- `insert(pgTable)` binds pg wire forms: `captured_at` as ISO text
  (`toISOString()`), `text[]` as `{"a","b"}` literals, booleans as 0/1.
- `defaultNow()` compiles to literal `now()` — `no such function` on D1,
  so every insert leaving a defaultNow column unset failed outright.
- Reads through pg mappers corrupt: `new Date("…Z+0000")` = Invalid Date,
  text[] literals pass `parsePgArray` (which mangles JSON input), booleans
  come back raw 0/1 so `x === true` fails.
- The copy pipeline (`toSqliteTyped`) already writes the sqlite-schema form:
  epoch-ms integers, JSON text, 0/1. So runtime writes and copied rows would
  have stored two different shapes in the same columns, and SQLite orders
  INTEGER < TEXT, breaking ordering and `gte` across the seam.

## Decision

Canonical form = the sqlite-schema form (epoch-ms integers for timestamps,
JSON text for arrays/jsonb, 0/1 for booleans), matching the copy pipeline and
`schema.sqlite` column modes.

Enforced once in `createD1Db` by `applyPgCodec`, which swaps each pg
table/column for its same-named sqlite twin at the points where values cross:

- `insert`/`update`/`delete`: table argument translated, so `.values`/`.set`
  encode canonically and omitted `defaultNow` columns take the sqlite DDL
  default (the julianday ms expression already present in migrations-d1).
- `select(fields)` and `.returning(fields)`: field columns translated so
  rows decode through sqlite mappers (int -> Date, JSON text -> array/object,
  0/1 -> boolean). `.from(pgTable)` is translated for field-less selects.
- `dialect.sqlToQuery`: a pre-pass clones `sql` chunks and rewrites `Param`
  encoders pg -> sqlite, covering `where`/`join`/`eq`/`inArray`/`gte` params,
  placeholders, raw `db.all(sql)`, and batch entries.
- `db.query` needs nothing: the client is built with the sqlite schema.

Verified by `pg-codec.test.ts` (8 tests through the real `setD1Binding` + `db`
proxy path): raw storage typeofs are canonical, read-backs equal inputs,
`.returning` decodes, `gte`/ordering work across runtime-written and
copy-written rows, `onConflict` resolves. A guard test asserts the drizzle
internals the codec patches still exist.

## Alternatives considered

- **Swap call sites to sqlite table objects.** Hundreds of insert/update/
  select sites would each need a dialect-aware table reference; the shared
  `db` is pg-typed, so the diff multiplies for zero benefit.
- **Driver-level value codec by JS type.** Impossible: pg mappers run inside
  drizzle before binding, so the driver only sees strings — an ISO timestamp
  string is indistinguishable from real text.
- **Dual-form readers everywhere.** The fallback we started with: `CASE
  typeof(col)`, brace-swap before `json_each`, `new Date(raw)` mapWith on
  every timestamp field. It spreads a fragile rule into every future query
  and still leaves writes storing pg literals. Rejected.
- **pg-wire storage as canonical** (ISO text, `{"a"}` literals, copy script
  rewritten to match). Breaks `json_each`, breaks int-vs-text ordering, and
  contradicts the generated `schema.sqlite` modes. Rejected.

## Consequences

- `eq`/`gte`/`orderBy`/decodes work unbranched on D1; `defaultNow()` inserts
  work (sqlite DDL default).
- pg-only *syntax* still needs `isD1` ports (`@>`, `unnest`, `to_char`,
  `->>`, `distinctOn`, `jsonb_*`, `ilike`, `mode()`). The codec fixes values,
  not syntax.
- Gaps (documented in pg-codec.ts): a raw `Date` interpolated into `sql``
  has no column encoder — the codec throws at query-build time; fields
  decoded through aliased subquery columns keep pg decoders (D1 arms select
  `sql` fragments instead).
- The codec patches drizzle internals (builder stage methods, `Param`
  encoders, `dialect.sqlToQuery`), so `drizzle-orm` is pinned to exact
  `0.45.2` in every workspace manifest.
- Tie semantics on the `distinctOn` ports: `DISTINCT ON` has no
  deterministic tie-breaker on equal `captured_at`, so Postgres picks an
  unspecified row. The D1 port returns the first-inserted row (rowid order
  after the same sort). Both sides are documented in
  `geo-checks-ordering.test.ts`; pg parity is asserted there for non-tie
  fixtures only (gated on `KOLARIA_TEST_PG_DSN`).

## Reconsider when

A `drizzle-orm` upgrade: re-verify the internals the codec touches
(`Param.encoder`, `sqlToQuery`, builder `.values`/`.set`/`.returning`/`.from`
stages) — the guard test in `pg-codec.test.ts` fails loudly if they moved.
Also reconsider if callsites are ever migrated to import sqlite table
objects directly; the codec could then be retired.
