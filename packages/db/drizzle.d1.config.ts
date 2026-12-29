import { defineConfig } from "drizzle-kit";

/**
 * drizzle-kit config for the D1 (SQLite) schema.
 * Use `bunx drizzle-kit generate --config packages/db/drizzle.d1.config.ts`
 * to emit D1 migration SQL into packages/db/migrations-d1, then apply with
 * `wrangler d1 migrations apply <db-name>`.
 */
export default defineConfig({
  schema: "./packages/db/src/schema.sqlite.ts",
  out: "./packages/db/migrations-d1",
  dialect: "sqlite",
});
