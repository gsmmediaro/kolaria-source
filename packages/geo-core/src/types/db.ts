import type { db } from "@notra/db/drizzle";

// The pg transaction drizzle passes to db.transaction(). Shared helpers are
// typed against this. On D1, withSerialized()/runTx() pass the D1 client —
// which exposes the same .query/.select/.insert/.update/.delete/.execute
// surface at runtime. Callers get a compatible handle via a cast in the seam
// (see @notra/db/d1/exec), so this stays the pg tx type and does not change.
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
