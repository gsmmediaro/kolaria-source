import "./utils/infrastructure";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import type { GeoWriterBrief } from "@notra/ai/types/geo-writer";
import { withSerialized } from "@notra/db/d1/exec";
import {
  geoContentBriefs,
  geoMentionChecks,
  geoScans,
  geoSettings,
  projects,
} from "@notra/db/schema";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { GEO_MAX_LANGUAGES } from "../src/constants/geo";
import { GeoFeatureFlagService } from "../src/deps";
import {
  geoDefaultEngines,
  seedGeoModelCatalog,
} from "../src/utils/geo-model-catalog";
import { geoScanAnswerKey } from "../src/utils/geo-scan-plan";
import { geoBriefToMarkdown } from "../src/utils/geo-writer-brief-markdown";
import { testFeatureFlags } from "./constants/geo-boundaries";
import { createD1TestDb } from "./utils/d1-database";
import {
  database,
  initializeDatabase,
  resetDatabase,
  seedProject,
  swapDatabase,
  testDb,
} from "./utils/database";

const { addGeoTrackedEngine, addGeoTrackedLanguage } =
  await import("../src/geo/programs");
const { deleteGeoProject } = await import("../src/geo/projects");
const { loadGeoScanRun, loadGeoScanRuns } =
  await import("../src/geo/scan-history");
const { updateGeoContentBrief } = await import("../src/geo/writer");

const catalog = seedGeoModelCatalog();
const defaultEngines = new Set(geoDefaultEngines(catalog));
const extraCapableEngine = catalog.models.find(
  (model) => model.zdr !== "none" && !defaultEngines.has(model.id)
)?.id;
const nonCapableEngine = catalog.models.find(
  (model) => model.zdr === "none" && !defaultEngines.has(model.id)
)?.id;

beforeAll(initializeDatabase, 30_000);
afterAll(() => database.postgres.close());
beforeEach(resetDatabase);

/** Runs the same code path against a fresh D1 database via the `db` seam. */
async function onD1<T>(run: () => Promise<T>) {
  const { client } = await createD1TestDb();
  const previous = swapDatabase(client);
  try {
    return await run();
  } finally {
    swapDatabase(previous);
  }
}

async function settingsRow(projectId: string) {
  // db.select on the pg table maps text[] through the pg array parser — the
  // read path these columns use on both engines.
  const [row] = await testDb
    .select({
      engines: geoSettings.engines,
      languages: geoSettings.languages,
    })
    .from(geoSettings)
    .where(eq(geoSettings.projectId, projectId));
  return row;
}

/** runPromise with the feature-flag service the tracked-engine effect needs. */
function run<A, E>(
  effect: Effect.Effect<A, E, GeoFeatureFlagService>
): Promise<A> {
  return Effect.runPromise(
    effect.pipe(Effect.provideService(GeoFeatureFlagService, testFeatureFlags))
  );
}

/** Error _tag of a rejected Effect promise, or "success". */
async function failureTag(promise: Promise<unknown>) {
  try {
    await promise;
    return "success";
  } catch (error) {
    return (error as { _tag?: string })?._tag ?? "unknown";
  }
}

describe("geo settings array upserts (programs.ts)", () => {
  test("tracked engine CASE-upsert appends and dedupes identically", async () => {
    expect(extraCapableEngine).toBeDefined();
    const engine = extraCapableEngine ?? "engine-extra";

    async function fixture() {
      const scope = await seedProject("d1-engines");
      await testDb
        .update(geoSettings)
        .set({ engines: ["seeded-engine"], enforceZdr: false })
        .where(eq(geoSettings.projectId, scope.projectId));
      await run(addGeoTrackedEngine({ ...scope, engine }));
      const appended = await settingsRow(scope.projectId);
      // Already tracked -> row unchanged.
      await run(addGeoTrackedEngine({ ...scope, engine }));
      const deduped = await settingsRow(scope.projectId);
      return { appended: appended?.engines, deduped: deduped?.engines };
    }

    const pg = await fixture();
    const d1 = await onD1(fixture);
    expect(pg.appended).toEqual(["seeded-engine", engine]);
    expect(d1).toEqual(pg);
  });

  test("tracked engine CASE-upsert seeds defaults when engines is NULL", async () => {
    async function fixture() {
      const scope = await seedProject("d1-engines-null");
      // seedProject leaves engines NULL.
      await run(
        addGeoTrackedEngine({ ...scope, engine: extraCapableEngine ?? "x" })
      );
      return (await settingsRow(scope.projectId))?.engines;
    }

    const pg = await fixture();
    const d1 = await onD1(fixture);
    expect(d1).toEqual(pg);
    expect(pg).toContain(extraCapableEngine);
  });

  test("non-ZDR engine admitted only via nonZdrApprovedEngines membership", async () => {
    expect(nonCapableEngine).toBeDefined();
    const engine = nonCapableEngine ?? "non-zdr-engine";

    async function fixture() {
      const scope = await seedProject("d1-zdr-gate");
      await testDb
        .update(geoSettings)
        .set({ engines: ["seeded-engine"], nonZdrApprovedEngines: [engine] })
        .where(eq(geoSettings.projectId, scope.projectId));
      await run(addGeoTrackedEngine({ ...scope, engine }));
      return (await settingsRow(scope.projectId))?.engines;
    }

    const pg = await fixture();
    const d1 = await onD1(fixture);
    expect(pg).toEqual(["seeded-engine", engine]);
    expect(d1).toEqual(pg);
  });

  test("non-ZDR engine outside the approved list is rejected on both", async () => {
    const engine = nonCapableEngine ?? "non-zdr-engine";

    async function fixture() {
      const scope = await seedProject("d1-zdr-deny");
      await testDb
        .update(geoSettings)
        .set({ engines: ["seeded-engine"] })
        .where(eq(geoSettings.projectId, scope.projectId));
      const tag = await failureTag(
        run(addGeoTrackedEngine({ ...scope, engine }))
      );
      return { tag, engines: (await settingsRow(scope.projectId))?.engines };
    }

    const pg = await fixture();
    const d1 = await onD1(fixture);
    expect(pg.tag).toBe("GeoSettingsTrackingError");
    expect(pg.engines).toEqual(["seeded-engine"]);
    expect(d1).toEqual(pg);
  });

  test("tracked language CASE-upsert appends and stops at the cap", async () => {
    async function fixture() {
      const scope = await seedProject("d1-languages");
      await testDb
        .update(geoSettings)
        .set({ languages: ["English", "German"] })
        .where(eq(geoSettings.projectId, scope.projectId));
      await run(addGeoTrackedLanguage({ ...scope, language: "French" }));
      const appended = await settingsRow(scope.projectId);

      const scopeCapped = await seedProject("d1-languages-cap");
      await testDb
        .update(geoSettings)
        .set({
          languages: ["English", "German", "French", "Spanish"].slice(
            0,
            GEO_MAX_LANGUAGES
          ),
        })
        .where(eq(geoSettings.projectId, scopeCapped.projectId));
      const tag = await failureTag(
        run(addGeoTrackedLanguage({ ...scopeCapped, language: "Italian" }))
      );
      const capped = await settingsRow(scopeCapped.projectId);
      return {
        appended: appended?.languages,
        capped: capped?.languages,
        tag,
      };
    }

    const pg = await fixture();
    const d1 = await onD1(fixture);
    expect(pg.appended).toEqual(["English", "German", "French"]);
    expect(pg.capped).toEqual(["English", "German", "French", "Spanish"]);
    expect(pg.tag).toBe("GeoSettingsTrackingError");
    expect(d1).toEqual(pg);
  });
});

describe("scan history jsonb reads (scan-history.ts)", () => {
  const planTasks = [
    {
      key: geoScanAnswerKey("prompt-1", "engine", "English", 0),
      promptId: "prompt-1",
      prompt: "Question one",
      engine: "engine",
      language: "English",
    },
  ];
  const plan = {
    totalChecks: 1,
    promptCount: 1,
    sequenceCount: 0,
    engines: ["engine"],
    languages: ["English"],
    tasks: planTasks,
    taskStates: {},
  };
  const checks = [
    {
      id: "check-1",
      scanId: "scan-1",
      promptId: "prompt-1",
      prompt: "Question one",
      answer: "Answer one",
      engine: "engine",
      language: "English",
      mentioned: true,
      sources: [
        { url: "https://a.example/x", title: "A" },
        { url: "https://b.example/y", title: "B" },
      ],
    },
    {
      id: "check-2",
      scanId: "scan-1",
      promptId: "prompt-1",
      prompt: "Question one",
      answer: "Answer two",
      engine: "engine",
      language: "English",
      turn: 1,
      mentioned: false,
      sources: [
        { url: "https://a.example/x", title: "A2" },
        { url: "https://c.example/z", title: null },
      ],
    },
  ];

  async function fixture() {
    const scope = await seedProject("d1-scan-history");
    const startedAt = new Date("2026-11-19T10:00:00.000Z");
    const capturedAt = new Date("2026-11-19T10:05:00.000Z");
    await testDb.insert(geoScans).values({
      id: "scan-1",
      ...scope,
      status: "completed",
      startedAt,
      finishedAt: new Date("2026-11-19T10:10:00.000Z"),
      plan,
    });
    await testDb.insert(geoMentionChecks).values(
      checks.map((check) => ({
        ...check,
        ...scope,
        capturedAt,
      }))
    );
    const runs = await Effect.runPromise(
      loadGeoScanRuns({ ...scope, offset: 0 })
    );
    const detail = await Effect.runPromise(
      loadGeoScanRun({ ...scope, scanId: "scan-1", offset: 0 })
    );
    return { runs, detail };
  }

  test("plan projection, filtered counts, source stats match pg", async () => {
    const pg = await fixture();
    const d1 = await onD1(fixture);

    // `plan - 'tasks' - 'taskStates'` vs json_remove: no payload keys survive.
    const pgPlan = pg.runs.runs[0]?.plan as Record<string, unknown> | null;
    expect(pgPlan && "tasks" in pgPlan).toBe(false);
    expect(pgPlan && "taskStates" in pgPlan).toBe(false);
    // count(*) filter: 1 mention of 2 checks.
    expect(pg.runs.runs[0]?.checks).toBe(2);
    expect(pg.runs.runs[0]?.mentions).toBe(1);
    // jsonb_array_length + distinct source urls.
    expect(pg.detail?.results.map((row) => row.sources)).toEqual([2, 2]);
    expect(pg.detail?.uniqueSources).toBe(3);
    expect(pg.detail?.results.map((row) => row.mentioned)).toEqual([
      true,
      false,
    ]);
    expect(pg.detail?.pendingTotal).toBe(0);

    expect(d1).toEqual(pg);
  });
});

describe("content brief monotonic update (writer.ts)", () => {
  const brief: GeoWriterBrief = {
    targetPrompt: "What does ACME ship?",
    intent: "learn what the product does",
    contentSubtype: "guide",
    workingTitle: "ACME product guide",
    audience: "founders",
    jobToBeDone: "evaluate the product",
    sections: [
      {
        heading: "What ACME ships",
        goal: "Explain the product",
        claims: ["ACME ships a CLI"],
      },
      {
        heading: "How the CLI works",
        goal: "Show the install path",
        claims: ["brew install acme"],
      },
      {
        heading: "Pricing",
        goal: "State the pricing model",
        claims: ["ACME is free for solo use"],
      },
    ],
    questionsToAnswer: ["Is ACME self-serve?"],
    internalLinks: [],
    acceptanceChecklist: ["Mentions the CLI"],
  };

  async function fixture() {
    const scope = await seedProject("d1-writer");
    await testDb.insert(geoContentBriefs).values({
      id: "brief-1",
      organizationId: scope.organizationId,
      projectId: scope.projectId,
      brandSettingsId: `brand-${scope.projectId}`,
      topic: "ACME",
      brief,
      status: "draft",
    });
    const current = await testDb.query.geoContentBriefs.findFirst({
      where: eq(geoContentBriefs.id, "brief-1"),
    });
    const before = current?.updatedAt;
    expect(before).toBeInstanceOf(Date);

    const markdown = geoBriefToMarkdown({
      ...brief,
      workingTitle: "ACME product guide (revised)",
    });
    const detail = await Effect.runPromise(
      updateGeoContentBrief({
        ...scope,
        briefId: "brief-1",
        expectedUpdatedAt: (before ?? new Date(0)).toISOString(),
        markdown,
      })
    );

    // A stale CAS token must conflict on both engines.
    const staleTag = await failureTag(
      Effect.runPromise(
        updateGeoContentBrief({
          ...scope,
          briefId: "brief-1",
          expectedUpdatedAt: (before ?? new Date(0)).toISOString(),
          markdown,
        })
      )
    );
    return {
      title: detail.brief.workingTitle,
      sections: detail.brief.sections.length,
      bumped: new Date(detail.updatedAt).getTime() > (before?.getTime() ?? -1),
      staleTag,
    };
  }

  test("CAS + monotonic updatedAt bump behave identically", async () => {
    const pg = await fixture();
    const d1 = await onD1(fixture);

    // workingTitle is not in the markdown; it stays the stored title. The
    // round-trip is verified by the parsed sections count.
    expect(pg.title).toBe("ACME product guide");
    expect(pg.sections).toBe(3);
    expect(pg.bumped).toBe(true);
    expect(pg.staleTag).toBe("GeoContentBriefConflictError");
    expect(d1).toEqual(pg);
  });
});

// On pg, deleteGeoProject took geo-organization then geo-project advisory
// locks — the same project keyspace every other project writer uses. The D1
// port must take the same geo-project lease or a delete can interleave with
// a project-scoped writer (personas, programs, sequences, discover).
describe("deleteGeoProject serialization", () => {
  /** Resolves "pending" when `p` is still unsettled after `ms`. */
  async function outcome(p: Promise<unknown>, ms = 300) {
    return await Promise.race([
      p.then(
        () => "resolved",
        (e) => `rejected:${e instanceof Error ? e.message : String(e)}`
      ),
      new Promise((r) => setTimeout(() => r("pending"), ms)),
    ]);
  }

  test("waits on the geo-project lease like other project writers", async () => {
    await onD1(async () => {
      const victim = await seedProject("proj-victim");
      // A second project in the same org so the last-project guard passes.
      await seedProject("proj-survivor");

      let pending: Promise<unknown> | undefined;
      await withSerialized(
        testDb,
        `geo-project:${victim.projectId}`,
        async () => {
          pending = run(
            deleteGeoProject(victim.organizationId, victim.projectId)
          );
          expect(await outcome(pending)).toBe("pending");
        }
      );
      await pending;

      const left = await testDb.query.projects.findFirst({
        where: eq(projects.id, victim.projectId),
      });
      expect(left).toBeUndefined();
    });
  }, 30_000);

  test("deletes on pg with the restored advisory + row locks", async () => {
    const victim = await seedProject("proj-victim-pg");
    await seedProject("proj-survivor-pg");

    await run(deleteGeoProject(victim.organizationId, victim.projectId));

    const left = await testDb.query.projects.findFirst({
      where: eq(projects.id, victim.projectId),
    });
    expect(left).toBeUndefined();
  });
});
