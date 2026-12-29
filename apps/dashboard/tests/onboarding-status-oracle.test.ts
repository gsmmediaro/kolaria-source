// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { afterAll, describe, expect, it } from "bun:test";

import { clearD1Binding, db, setD1Binding } from "@notra/db/drizzle";
import { sql } from "drizzle-orm";

import { queryOnboardingStatus } from "@/lib/onboarding/status";

/**
 * pg-vs-D1 oracle for the onboarding status flags. The four `exists()`
 * probes are raw sql fields (no column encoder), so pg decodes real booleans
 * while D1 returns 0/1; `mapWith(Boolean)` must normalize both backends to
 * strict booleans (the response is serialized straight to the sidebar).
 *
 * pg oracle: `ORACLE_DATABASE_URL` (default: the local docker oracle).
 */

const ORACLE_URL =
  process.env.ORACLE_DATABASE_URL ??
  "postgres://postgres:oracle@localhost:5433/oracle";

function makeBinding() {
  const raw = new Database(":memory:");
  const binding = {
    exec: (q: string) => {
      raw.exec(q);
      return Promise.resolve();
    },
    prepare: (q: string) => {
      const mk = (args: unknown[]) => ({
        run: () => {
          const info = raw.prepare(q).run(...(args as never[]));
          return Promise.resolve({
            success: true,
            meta: { changes: info.changes },
          });
        },
        first: <T>() =>
          Promise.resolve(raw.prepare(q).get(...(args as never[])) as T),
        all: <T>() =>
          Promise.resolve({
            results: raw.prepare(q).all(...(args as never[])) as T,
            meta: {},
          }),
        raw: () => raw.prepare(q).values(...(args as never[])),
      });
      return { bind: (...a: unknown[]) => mk(a), run: () => mk([]).run() };
    },
    batch: async (stmts: { run(): Promise<{ success: boolean }> }[]) => {
      raw.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) {
          out.push(await s.run());
        }
        raw.exec("COMMIT");
        return out;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { raw, binding };
}

function usePg() {
  clearD1Binding();
  process.env.DATABASE_URL = ORACLE_URL;
}

function useD1() {
  const { raw, binding } = makeBinding();
  setD1Binding(binding as never);
  return raw;
}

// Minimal tables: only the columns the status query references.
const PG_DDL = `
  drop table if exists geo_settings cascade;
  drop table if exists content_triggers cascade;
  drop table if exists github_integrations cascade;
  drop table if exists brand_settings cascade;
  drop table if exists organizations cascade;
  create table organizations (
    id text primary key,
    onboarding_completed boolean not null default false,
    onboarding_dismissed boolean not null default false
  );
  create table brand_settings (organization_id text not null);
  create table github_integrations (organization_id text not null);
  create table content_triggers (
    organization_id text not null,
    source_type text not null
  );
  create table geo_settings (organization_id text not null);
  insert into organizations (id, onboarding_completed, onboarding_dismissed)
    values ('o1', false, false);
  insert into brand_settings (organization_id) values ('o1');
  insert into github_integrations (organization_id) values ('o1');
  insert into content_triggers (organization_id, source_type)
    values ('o1', 'manual');
`;

const SQLITE_DDL = `
  CREATE TABLE organizations (
    id TEXT PRIMARY KEY,
    onboarding_completed INTEGER NOT NULL DEFAULT 0,
    onboarding_dismissed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE brand_settings (organization_id TEXT NOT NULL);
  CREATE TABLE github_integrations (organization_id TEXT NOT NULL);
  CREATE TABLE content_triggers (
    organization_id TEXT NOT NULL,
    source_type TEXT NOT NULL
  );
  CREATE TABLE geo_settings (organization_id TEXT NOT NULL);
  INSERT INTO organizations (id, onboarding_completed, onboarding_dismissed)
    VALUES ('o1', 0, 0);
  INSERT INTO brand_settings (organization_id) VALUES ('o1');
  INSERT INTO github_integrations (organization_id) VALUES ('o1');
  INSERT INTO content_triggers (organization_id, source_type)
    VALUES ('o1', 'manual');
`;

describe("onboarding status flags: pg vs D1 oracle", () => {
  it("returns strict booleans on both backends", async () => {
    usePg();
    await db.execute(sql.raw(PG_DDL));
    const pg = await queryOnboardingStatus("o1");

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    const d1 = await queryOnboardingStatus("o1");

    expect(d1).toEqual(pg);
    expect(pg).toEqual({
      onboardingCompleted: false,
      onboardingDismissed: false,
      hasBrandIdentity: true,
      hasIntegration: true,
      hasSchedule: false,
      hasGeoTracking: false,
    });
    // Regression guard: `exists()` returns 0/1 on D1 without mapWith, which
    // would serialize as numbers into the sidebar response.
    for (const value of Object.values(pg ?? {})) {
      expect(typeof value).toBe("boolean");
    }
    for (const value of Object.values(d1 ?? {})) {
      expect(typeof value).toBe("boolean");
    }
  }, 60_000);
});

afterAll(() => {
  clearD1Binding();
});
