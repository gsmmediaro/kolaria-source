// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { createD1Db } from "@notra/db/drizzle-d1";
import { geoScans } from "@notra/db/schema-sqlite";

import {
  omitScanTasksPlanSet,
  taskStatusSets,
} from "../src/geo/scan-task-status";

// bun:sqlite-backed D1Database shim: prepare/bind/run/first/all + batch + exec.
// batch() runs inside a real local transaction, matching D1's atomic batch.
function makeBinding() {
  const db = new Database(":memory:");
  const binding = {
    exec: (q: string) => {
      db.exec(q);
      return Promise.resolve();
    },
    prepare: (q: string) => {
      const mk = (args: unknown[]) => ({
        run: () => {
          const info = db.prepare(q).run(...(args as never[]));
          return Promise.resolve({
            success: true,
            meta: { changes: info.changes },
          });
        },
        first: <T>() =>
          Promise.resolve(db.prepare(q).get(...(args as never[])) as T),
        all: <T>() =>
          Promise.resolve(db.prepare(q).all(...(args as never[])) as T),
        raw: () => db.prepare(q).values(...(args as never[])),
      });
      return { bind: (...a: unknown[]) => mk(a), run: () => mk([]).run() };
    },
    batch: async (stmts: { run(): Promise<{ success: boolean }> }[]) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) {
          out.push(await s.run());
        }
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db, binding };
}

function d1Db() {
  const { db, binding } = makeBinding();
  db.exec(
    "CREATE TABLE geo_scans (" +
      "id TEXT PRIMARY KEY," +
      "organization_id TEXT NOT NULL," +
      "project_id TEXT NOT NULL," +
      "status TEXT NOT NULL DEFAULT 'running'," +
      "plan TEXT," +
      "plan_summary TEXT" +
      ")"
  );
  db.exec(
    "INSERT INTO geo_scans (id, organization_id, project_id, status, plan, plan_summary)" +
      " VALUES ('scan-1', 'org-1', 'proj-1', 'running', NULL, NULL)"
  );
  const client = createD1Db(binding as never);
  return { db, client };
}

function planOf(db: Database) {
  return JSON.parse(
    (db.prepare("SELECT plan FROM geo_scans").get() as { plan: string }).plan
  ) as {
    tasks?: { key: string }[];
    totalChecks?: number;
    taskStates?: Record<string, string>;
  };
}

function summaryOf(db: Database) {
  const raw = db.prepare("SELECT plan_summary FROM geo_scans").get() as {
    plan_summary: string | null;
  };
  return raw.plan_summary === null
    ? null
    : (JSON.parse(raw.plan_summary) as {
        taskCounts: {
          engine: string;
          totalChecks?: number;
          failedChecks: number;
        }[];
      });
}

function setPlan(db: Database, plan: unknown, summary: unknown) {
  db.prepare(
    "UPDATE geo_scans SET plan = ?, plan_summary = ? WHERE id = 'scan-1'"
  ).run(
    JSON.stringify(plan),
    summary === null ? null : JSON.stringify(summary)
  );
}

const KEY_A = JSON.stringify(["p1", "openai", "en"]);
const KEY_B = JSON.stringify(["p1", "claude", "en"]);

const BASE_PLAN = {
  tasks: [
    { key: KEY_A, prompt: "p1" },
    { key: KEY_B, prompt: "p1" },
  ],
  totalChecks: 2,
  taskStates: {},
};

const BASE_SUMMARY = {
  taskCounts: [
    { engine: "openai", totalChecks: 1, failedChecks: 0 },
    { engine: "claude", totalChecks: 1, failedChecks: 0 },
  ],
};

describe("omitScanTasksPlanSet on D1 (sqlite oracle)", () => {
  it("drops omitted tasks and recounts totalChecks", async () => {
    const { db, client } = d1Db();
    setPlan(db, BASE_PLAN, null);
    await client
      .update(geoScans)
      .set({ plan: omitScanTasksPlanSet(true, [KEY_B]) });
    const plan = planOf(db);
    expect(plan.tasks?.map((t) => t.key)).toEqual([KEY_A]);
    expect(plan.totalChecks).toBe(1);
  });

  it("keeps all tasks when the key list misses", async () => {
    const { db, client } = d1Db();
    setPlan(db, BASE_PLAN, null);
    await client
      .update(geoScans)
      .set({ plan: omitScanTasksPlanSet(true, ["nope"]) });
    const plan = planOf(db);
    expect(plan.tasks?.length).toBe(2);
    expect(plan.totalChecks).toBe(2);
  });
});

describe("taskStatusSets on D1 (sqlite oracle)", () => {
  it("sets the task state and bumps the matching engine's failedChecks", async () => {
    const { db, client } = d1Db();
    setPlan(db, BASE_PLAN, BASE_SUMMARY);
    await client
      .update(geoScans)
      .set(taskStatusSets(true, KEY_A, "openai", "failed"));
    const plan = planOf(db);
    expect(plan.taskStates?.[KEY_A]).toBe("failed");
    const summary = summaryOf(db);
    expect(summary?.taskCounts).toEqual([
      { engine: "openai", totalChecks: 1, failedChecks: 1 },
      { engine: "claude", totalChecks: 1, failedChecks: 0 },
    ]);
  });

  it("failed -> running decrements the engine counter back", async () => {
    const { db, client } = d1Db();
    setPlan(
      db,
      { ...BASE_PLAN, taskStates: { [KEY_A]: "failed" } },
      {
        taskCounts: [
          { engine: "openai", totalChecks: 1, failedChecks: 1 },
          { engine: "claude", totalChecks: 1, failedChecks: 0 },
        ],
      }
    );
    await client
      .update(geoScans)
      .set(taskStatusSets(true, KEY_A, "openai", "running"));
    const plan = planOf(db);
    expect(plan.taskStates?.[KEY_A]).toBe("running");
    const summary = summaryOf(db);
    expect(summary?.taskCounts.at(0)?.failedChecks).toBe(0);
  });

  it("rewriting the same status leaves planSummary untouched", async () => {
    const { db, client } = d1Db();
    const summary = {
      taskCounts: [
        { engine: "openai", totalChecks: 1, failedChecks: 1 },
        { engine: "claude", totalChecks: 1, failedChecks: 0 },
      ],
    };
    setPlan(db, { ...BASE_PLAN, taskStates: { [KEY_A]: "failed" } }, summary);
    await client
      .update(geoScans)
      .set(taskStatusSets(true, KEY_A, "openai", "failed"));
    expect(summaryOf(db)).toEqual(summary);
  });

  it("null planSummary stays null", async () => {
    const { db, client } = d1Db();
    setPlan(db, BASE_PLAN, null);
    await client
      .update(geoScans)
      .set(taskStatusSets(true, KEY_A, "openai", "failed"));
    expect(summaryOf(db)).toBeNull();
    expect(planOf(db).taskStates?.[KEY_A]).toBe("failed");
  });

  it("a dotted key does not split into a nested path", async () => {
    const { db, client } = d1Db();
    setPlan(db, BASE_PLAN, BASE_SUMMARY);
    const dotted = JSON.stringify(["p.1", "open.ai", "en"]);
    await client
      .update(geoScans)
      .set(taskStatusSets(true, dotted, "openai", "failed"));
    const plan = planOf(db);
    expect(plan.taskStates?.[dotted]).toBe("failed");
    // The dotted key must be one member, not nested objects.
    expect(Object.keys(plan.taskStates ?? {})).toEqual([dotted]);
  });
});
