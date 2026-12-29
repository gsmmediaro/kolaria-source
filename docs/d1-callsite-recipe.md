# Kolaria D1 callsite conversion recipe

Reference for converting each Postgres/transaction callsite to the D1-safe form.
Built on `feat/d1-migration`. Primitives live in `packages/db/src/d1/` and are
exported via `@notra/db/d1/*`.

## The rule that governs everything

Real Cloudflare D1 cannot hold an interactive `BEGIN … COMMIT` across Worker
round trips. drizzle-orm 0.45.2's D1 `db.transaction()` emits literal
`begin`/`commit`/`savepoint` as separate statements, so it is **unsafe**. The
`db` proxy in `packages/db/src/drizzle.ts` resolves to the D1 client once a
Worker calls `setD1Binding(env.DB)`; its `.transaction()` **throws** a
descriptive error so an unported site fails loudly instead of silently losing
atomicity.

Two safe primitives on D1:
- `db.batch([stmts])` — a fixed list of prepared statements, atomic.
- `withSerialized(db, key, fn)` — a CAS lease on the `_d1_locks` table held
  while `fn` runs; gives the mutual exclusion `pg_advisory_xact_lock` gave.
- `runTx(db, fn)` — `db.transaction` stand-in for write-only callbacks that do
  not need read-then-write isolation (runs `fn` against the db on D1).

## Site types and how to convert each

### 1. Write-only transaction → `db.batch(...)` or `runTx`
Signature: callback issues only `tx.insert`/`tx.update`/`tx.delete`/`tx.execute`
with **no** `tx.select`, `tx.query.*`, `tx.execute(SELECT …)` read, and no lock.
These only need atomicity, not isolation.

```ts
// BEFORE
await db.transaction(async (tx) => {
  await tx.insert(a).values(v1);
  await tx.update(b).set(s).where(w);
});
// AFTER — atomic write set on D1 AND Postgres
await db.batch([
  db.insert(a).values(v1),
  db.update(b).set(s).where(w),
]);
```
If the write set is built conditionally, keep `runTx(db, async (tx) => …)` —
it executes the same statements via D1 without a fake tx. Prefer `db.batch`
when the statement list is known up front.

### 2. Read-then-write / lock-bearing transaction → `withSerialized`
Signature: callback reads (`tx.query.*`/`tx.select`), branches on the result,
then writes; or it took `pg_advisory_xact_lock`/`.for("update")`/SAVEPOINT.
These need isolation → hold a lease so no interleaved writer can slip between
the read and the write.

```ts
// BEFORE
await db.transaction(async (tx) => {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`geo-project:${projectId}`}, 0))`);
  const cur = await tx.select({count:count()}).from(t).where(w);
  if ((cur[0]?.count ?? 0) >= MAX) return "limit";
  await tx.insert(t).values(v);
});
// AFTER
import { withSerialized } from "@notra/db/d1/exec";
await withSerialized(db, `geo-project:${projectId}`, async (tx) => {
  const cur = await tx.select({count:count()}).from(t).where(w);
  if ((cur[0]?.count ?? 0) >= MAX) return "limit";
  await tx.insert(t).values(v);
});
```
- Lock key = the same string the advisory lock hashed (`geo-project:<id>`,
  `gsc-integration:<org>`, `brand-reference-memory:<id>`, `geo-shelf-sync:<id>`,
  `mcp-session-tool-activation:<org>:<sess>:<surface>`, org/member/user ids).
- Remove the inner `lockGeoProject`/`lockGeoOrganization`/advisory `tx.execute`;
  `withSerialized` holds the lease before `fn` runs. `lockGeo*` is already a
  no-op on D1 for safety inside a serialized block.
- Drop `.for("update")` — no row locks on D1; the lease provides exclusion.
- Nested lock ordering (org before project) is preserved by taking the
  outermost lock key in `withSerialized`.

### 3. `xmin` optimistic concurrency → version column
`xmin` is a Postgres internal with no SQLite equivalent. Site:
`packages/db/src/utils/brand-reference-memory.ts` uses `xmin::text` as a
compare-and-set token. Replace with an explicit guard: add an integer
`row_version` column (default 0, bumped on each update) or guard on a
content-hash/`updated_at` equality:

```ts
// BEFORE: read rowVersion: sql`xmin::text`, update WHERE xmin::text = ${rv}
// AFTER: add `row_version` int column; read it; update
//   WHERE id = ? AND row_version = ? SET row_version = row_version + 1
```

### 4. pg-only SQL → SQLite equivalents
| pg | SQLite |
|---|---|
| `col @> array[x]::text[]` | `EXISTS (SELECT 1 FROM json_each(col) je WHERE je.value = x)` |
| `col <@ array[...]` | `NOT EXISTS (SELECT 1 FROM json_each(col) je WHERE je.value NOT IN (...))` |
| `count(*) filter (where c)` | `SUM(CASE WHEN c THEN 1 ELSE 0 END)` |
| `x::date` | `date(x)` |
| `x::int` | `CAST(x AS integer)` |
| `x::text` | `CAST(x AS text)` |
| `x::text[]` / `ARRAY[...]` | JSON text / `json_array(...)` |
| `jsonb_agg(y)` | `json_group_array(y)` |
| `jsonb_build_object(k,v)` | `json_object(k, v)` |
| `jsonb_set(doc, path, v)` | `json_set(doc, path, v)` |
| `jsonb_array_elements(x)` | `json_each(x)` |
| `md5(string_agg(...))` | app-side hash of `group_concat`, or `group_concat` + hash in JS |
| `ILIKE` | `LIKE` (sqlite LIKE is case-insensitive for ASCII) |
| `RETURNING` | supported in SQLite 3.35+ (keep) |

## Oracle-test template (required per rewritten query)
Run the same fixture through the pg query and the SQLite query and assert
identical results — that is the proof the rewrite is correct.

```ts
import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";

it("geo-checks aggregate matches on pg and sqlite", async () => {
  const sqlite = new Database(":memory:");
  // create the sqlite table + insert identical fixture rows, then run the
  // rewritten query and compare to the expected result computed by hand.
  const rows = sqlite.query(`SELECT SUM(CASE WHEN ... THEN 1 ELSE 0 END) ...`).all();
  expect(rows).toEqual([{ mentions: 2, checks: 3 }]);
});
```
For pg-side oracles, point a local Postgres at a fixture DB and run the original
query; assert both engines return the same rows.

## Verify
```bash
cd <worktree>
bun run check-types            # scoped package, or:
bunx tsc --noEmit <file>
bun test <test-file>
bun run check                  # repo lint/type gate before commit
```

## Work split (from `rg -ln "\.transaction\("` on feat/d1-migration)

### Helper agent: write-only / fixed-set (feat/d1-tx-sweep)
Mechanical `db.batch`/`runTx` conversions. **Exclude** `apps/api/**` (dead
code, compile-only) and `packages/db/src/d1/**` (the seam itself).
```
packages/geo-core/src/geo/ingest.ts            (1)
packages/geo-core/src/geo/search-console.ts    (1)
packages/geo-core/src/geo/discover.ts          (2)
packages/geo-core/src/geo/writer.ts            (1)
packages/ai/src/utils/content-schedules.ts     (1)
packages/ai/src/integrations/mcp-oauth.ts      (1)
packages/ai/src/autonomy/run-store.ts          (1)
packages/ai/src/utils/image-post-service.ts    (1)
packages/ai/src/utils/post-service.ts          (1)
apps/dashboard/src/lib/workflows/schedule/handlers/image.ts  (1)
apps/dashboard/src/lib/sitemap/storage.ts      (1)
apps/dashboard/src/lib/organizations/actions.ts(1)
apps/dashboard/src/lib/orpc/routers/automation.ts (2)
apps/dashboard/src/lib/orpc/routers/brand.ts   (2)
apps/dashboard/src/lib/orpc/routers/content.ts (1)
apps/dashboard/src/lib/brand-guidelines.ts     (3)
apps/dashboard/src/app/api/organizations/[organizationId]/chat/posts/route.ts (1)
(+ crack-workbench mirrors of the dashboard files — same edits)
```
> Caution: a file matching "no lock regex" may still read via `tx.query`/`tx.select`.
> If the callback reads before writing, treat it as type 2 (withSerialized), not batch.

### Owner (me): locks / read-then-write / xmin / SQL rewrites
```
packages/db/src/utils/brand-reference-memory.ts   (xmin + lock + ext I/O)
packages/geo-core/src/geo/{programs,sequence-generation,sequences,suggestions}.ts
packages/ai/src/integrations/{google-search-console,mcp-store,mcp,mcp-tool-index}.ts
packages/ai/src/utils/{content-publication,save-github-repository-selection}.ts
packages/ai/src/autonomy/ship.ts
apps/dashboard + crack-workbench: geo-shelf/*, auth/{backup-codes,membership-upsert},
  orpc/routers/user.ts, social-connect/connect.ts, workflows/on-demand/reconcile.ts
packages/tools/src/{utils/references,onboarding/*}.ts
```
### Dead code — compile only, do not port
`apps/api/**` (10 sites incl. schedules.ts x6) — nothing deploys apps/api.
