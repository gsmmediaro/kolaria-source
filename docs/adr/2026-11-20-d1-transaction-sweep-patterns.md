# D1 transaction sweep: runTx vs withSerialized vs db.transaction

- Date: 2026-11-20
- Related: `packages/db/src/d1/exec.ts` (`runTx`, `withSerialized`), `packages/db/src/d1/tx-sweep.test.ts`, `docs/d1-callsite-recipe.md`

## Context

The Cloudflare/D1 migration replaced `db.transaction()` (Postgres-only) across
~25 call sites. D1 has no interactive transaction over the wire, so `runTx`
was rebuilt as record+batch: a `recordingD1Db` captures each awaited write and
commits them with a single `client.batch()`. That made the earlier flat
`db.transaction` → `runTx` sweep insufficient.

## Constraints and evidence

Inside `runTx` on D1, any call that needs a *result mid-callback* —
`.returning()`, `.all`, `.get`, `.run`, `select`, `query`, or a read used to
branch — throws `D1RunTxReadError`. `withSerialized(db, key, fn)` instead runs
`fn` on the real client under a `_d1_locks` CAS lease, so reads and
`.returning()` work on D1 (and it maps to a real tx + `pg_advisory_xact_lock`
on Postgres). A bun:sqlite oracle test (`tx-sweep.test.ts`) proves both the
insert-or-skip conditional and the WHERE-guarded no-op behave identically on
the D1 shim.

## Decision

Assign each site to the cheapest primitive that preserves its read/write
needs:

- **runTx (fixed write set)** — sites whose callback is all unconditional
  writes. Batch them.
- **runTx + read-back after the tx** — sites that used `.returning()` only to
  *return/validate* a row afterwards. Drop `.returning()`, precompute ids, and
  read the row back outside the tx.
- **withSerialized** — sites with *true* read-then-write branches (the write
  depends on a result read inside). Key the lock on the contended entity.
- **keep `db.transaction`** — sites with Postgres-only SQL (`date_trunc`,
  `interval`, `greatest`, `@>`/`::jsonb` CASE) owned by the D1 agent's SQL
  branch; a batch seam can't express them.

## Alternatives considered

- **Convert everything to `withSerialized`** — rejected: it serializes on a
  CAS lease (extra round-trips, retry pressure) for sites that only need one
  batch. `runTx` is cheaper for fixed write sets.
- **Keep `.returning()` inside `runTx`** — impossible on D1; throws by design.
- **Leave pg-only SQL on `runTx`** — the batch can't run those statements on
  D1 regardless of primitive; they need the D1 agent's SQL translation.

## Consequences

Read-back-after-tx sites issue one extra query (vs. `.returning()`), accepted
because it runs once outside the batch rather than serializing the whole
block. `withSerialized` sites gain correctness on D1 at the cost of a lock
row; their lock keys (`gsc-integration:<org>`, `post-collection:<id>`) must be
stable or serialization silently degrades to best-effort. The D-site files
still fail on D1 until the SQL branch lands, so they are not D1-safe yet.

## Reconsider when

If D1 gains interactive transactions (or a `RETURNING`-capable batch path),
the runTx+read-back and withSerialized split can collapse back to plain
`runTx`. If the lock-table contention shows up hot under load, revisit
per-entity keying or a DO-based lock.
