// @ts-expect-error bun:sqlite is a runtime builtin with no types in this tsconfig
import { Database } from "bun:sqlite";
import { afterAll, describe, expect, it } from "bun:test";

import { clearD1Binding, db, setD1Binding } from "@notra/db/drizzle";
import { sql } from "drizzle-orm";

import { GEO_SHELF_CITATION_WINDOW_DAYS } from "@/constants/geo-shelf";
import { queryCitedShelfPages } from "@/lib/geo-shelf/citation-query";
import {
  insertGeoShelfSources,
  listGeoShelfCitationStates,
  listGeoShelfSourceUrls,
  patchGeoShelfSource,
  queryGeoShelfSourcePage,
  updateGeoShelfCitations,
} from "@/lib/geo-shelf/store";
import type {
  GeoShelfPageQuery,
  GeoShelfSource,
  GeoShelfStoreKey,
} from "@/types/geo-shelf";

/**
 * pg-vs-D1 oracle tests for the geo-shelf store rewrites. Identical fixtures
 * run through the production functions against real Postgres and a bun:sqlite
 * D1 shim; results must be deep-equal.
 *
 * Timestamp storage is the canonical epoch-ms integer on D1 (pg-codec swaps
 * pg columns for their sqlite twins at the value boundary, so Date objects
 * round-trip correctly).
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

async function execPg(q: string) {
  await db.execute(sql.raw(q));
}

// --- fixture DDL -----------------------------------------------------------

const PG_DDL = `
  drop table if exists geo_shelf_sources cascade;
  drop table if exists geo_mention_checks cascade;
  create table geo_shelf_sources (
    id text primary key,
    organization_id text not null,
    project_id text not null,
    url text not null,
    domain text not null,
    title text,
    kind text not null,
    ownership text not null,
    origin text not null,
    fetch_status text not null,
    last_fetched_at timestamptz,
    citations jsonb not null,
    placements jsonb not null,
    opportunity jsonb,
    created_by_user_id text,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (project_id, url)
  );
  create table geo_mention_checks (
    id text primary key,
    organization_id text not null,
    project_id text not null,
    engine text not null,
    prompt_id text not null,
    captured_at timestamptz not null,
    sources jsonb not null default '[]'::jsonb,
    grounding jsonb not null default '{}'::jsonb
  );
`;

const SQLITE_DDL = `
  CREATE TABLE geo_shelf_sources (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    url TEXT NOT NULL,
    domain TEXT NOT NULL,
    title TEXT,
    kind TEXT NOT NULL,
    ownership TEXT NOT NULL,
    origin TEXT NOT NULL,
    fetch_status TEXT NOT NULL,
    last_fetched_at INTEGER,
    citations TEXT NOT NULL,
    placements TEXT NOT NULL,
    opportunity TEXT,
    created_by_user_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (project_id, url)
  );
  CREATE TABLE geo_mention_checks (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    engine TEXT NOT NULL,
    prompt_id TEXT NOT NULL,
    captured_at INTEGER NOT NULL,
    sources TEXT NOT NULL DEFAULT '[]',
    grounding TEXT NOT NULL DEFAULT '{}'
  );
`;

// --- fixtures ---------------------------------------------------------------

const KEY: GeoShelfStoreKey = { organizationId: "o1", projectId: "p1" };

const T0 = "2026-01-01T00:00:00.000Z";
// Canonical D1 storage: epoch-ms integers (the pg-codec layer decodes them
// back to Date objects through the sqlite column twin).
const T0_MS = Date.parse(T0);

const own = (status: string) => ({
  competitorId: null,
  brandName: "Notra",
  brandDomain: "notra.ai",
  status,
  position: 1,
  hasLink: true,
  evidence: "fetch",
  excerpt: null,
  checkedAt: T0,
});
const rival = (id: string, status: string) => ({
  competitorId: id,
  brandName: "Rival",
  brandDomain: "rival.com",
  status,
  position: null,
  hasLink: false,
  evidence: "fetch",
  excerpt: null,
  checkedAt: T0,
});
const opp = (status: string, assignee: string | null) => ({
  id: `op-${status}-${assignee ?? "none"}`,
  status,
  priority: "medium",
  assigneeMemberId: assignee,
  pocMemberId: null,
  notes: null,
  dueAt: null,
  createdByUserId: "u1",
  resolvedAt: null,
  createdAt: T0,
  updatedAt: T0,
});
const cites = (windowCount: number) => ({
  windowCount,
  totalCount: windowCount,
  promptCount: 1,
  engines: ["chatgpt"],
  firstCitedAt: T0,
  lastCitedAt: T0,
});

interface ShelfSeed {
  id: string;
  url: string;
  domain: string;
  title: string;
  kind: string;
  ownership: string;
  origin: string;
  fetchStatus: string;
  placements: unknown[];
  citations: unknown;
  opportunity: unknown;
}

const SHELF_SEEDS: ShelfSeed[] = [
  {
    id: "s1",
    url: "https://listicle.com/best",
    domain: "listicle.com",
    title: "Best AI tools",
    kind: "listicle",
    ownership: "third_party",
    origin: "scan",
    fetchStatus: "ok",
    placements: [own("present"), rival("c1", "present")],
    citations: cites(5),
    opportunity: opp("open", "mem1"),
  },
  {
    id: "s2",
    url: "https://blog.com/review",
    domain: "blog.com",
    title: "Rival Review",
    kind: "review_site",
    ownership: "third_party",
    origin: "scan",
    fetchStatus: "ok",
    placements: [rival("c1", "present")],
    citations: cites(3),
    opportunity: opp("open", null),
  },
  {
    id: "s3",
    url: "https://forum.com/thread",
    domain: "forum.com",
    title: "Forum Thread",
    kind: "community",
    ownership: "third_party",
    origin: "manual",
    fetchStatus: "blocked",
    placements: [],
    citations: cites(0),
    opportunity: null,
  },
  {
    id: "s4",
    url: "https://notra.ai/product",
    domain: "notra.ai",
    title: "Notra Product",
    kind: "docs",
    ownership: "own",
    origin: "scan",
    fetchStatus: "ok",
    placements: [own("present")],
    citations: cites(7),
    opportunity: opp("won", "mem2"),
  },
  {
    // scan row on a bare-domain root URL: hidden from every read.
    id: "s5",
    url: "https://rootdomain.com",
    domain: "rootdomain.com",
    title: "Root Domain",
    kind: "other",
    ownership: "third_party",
    origin: "scan",
    fetchStatus: "ok",
    placements: [own("present")],
    citations: cites(9),
    opportunity: null,
  },
  {
    id: "s6",
    url: "https://pending.com/x",
    domain: "pending.com",
    title: "Pending Alpha Page",
    kind: "news",
    ownership: "third_party",
    origin: "scan",
    fetchStatus: "pending",
    placements: [],
    citations: cites(1),
    opportunity: null,
  },
];

async function seedShelfPg() {
  for (const s of SHELF_SEEDS) {
    await execPg(
      `insert into geo_shelf_sources
        (id, organization_id, project_id, url, domain, title, kind, ownership,
         origin, fetch_status, last_fetched_at, citations, placements,
         opportunity, created_by_user_id, created_at, updated_at)
       values ('${s.id}', 'o1', 'p1', '${s.url}', '${s.domain}', '${s.title}',
        '${s.kind}', '${s.ownership}', '${s.origin}', '${s.fetchStatus}',
        '2026-01-01 00:00:00+00', '${JSON.stringify(s.citations)}'::jsonb,
        '${JSON.stringify(s.placements)}'::jsonb,
        ${s.opportunity ? `'${JSON.stringify(s.opportunity)}'::jsonb` : "null"},
        'u1', '2026-01-01 00:00:00+00', '2026-01-01 00:00:00+00')`
    );
  }
}

function seedShelfSqlite(raw: Database) {
  for (const s of SHELF_SEEDS) {
    raw.exec(
      `INSERT INTO geo_shelf_sources
        (id, organization_id, project_id, url, domain, title, kind, ownership,
         origin, fetch_status, last_fetched_at, citations, placements,
         opportunity, created_by_user_id, created_at, updated_at)
       VALUES ('${s.id}', 'o1', 'p1', '${s.url}', '${s.domain}', '${s.title}',
        '${s.kind}', '${s.ownership}', '${s.origin}', '${s.fetchStatus}',
        ${T0_MS}, '${JSON.stringify(s.citations)}',
        '${JSON.stringify(s.placements)}',
        ${s.opportunity ? `'${JSON.stringify(s.opportunity)}'` : "NULL"},
        'u1', ${T0_MS}, ${T0_MS})`
    );
  }
}

interface CheckSeed {
  id: string;
  engine: string;
  promptId: string;
  capturedMs: number;
  sources: unknown[];
  grounding: unknown;
}

const DAY_MS = 86_400_000;
const NOW = Date.now();
const RECENT = NOW - DAY_MS;
const OLD = NOW - (GEO_SHELF_CITATION_WINDOW_DAYS + 10) * DAY_MS;

const CHECK_SEEDS: CheckSeed[] = [
  {
    id: "mc1",
    engine: "chatgpt",
    promptId: "pr1",
    capturedMs: RECENT,
    sources: [
      { url: "https://listicle.com/best", title: "Best AI tools" },
      { url: "https://blog.com/review", title: "" },
    ],
    grounding: { sources: [] },
  },
  {
    id: "mc2",
    engine: "chatgpt",
    promptId: "pr1",
    capturedMs: RECENT,
    sources: [{ url: "https://listicle.com/best", title: null }],
    grounding: {
      sources: [
        { url: "https://listicle.com/best", title: "Better title" },
        { url: "https://other.com/x", title: "Other Page" },
      ],
    },
  },
  {
    id: "mc3",
    engine: "claude",
    promptId: "pr2",
    capturedMs: OLD,
    sources: [],
    grounding: {
      sources: [{ url: "https://old.com/a", title: "Old Page" }],
    },
  },
];

function iso(ms: number): string {
  return new Date(ms).toISOString().replace("T", " ").slice(0, -1);
}

async function seedChecksPg() {
  for (const c of CHECK_SEEDS) {
    await execPg(
      `insert into geo_mention_checks
        (id, organization_id, project_id, engine, prompt_id, captured_at, sources, grounding)
       values ('${c.id}', 'o1', 'p1', '${c.engine}', '${c.promptId}',
        '${iso(c.capturedMs)}+00', '${JSON.stringify(c.sources)}'::jsonb,
        '${JSON.stringify(c.grounding)}'::jsonb)`
    );
  }
}

function seedChecksSqlite(raw: Database) {
  for (const c of CHECK_SEEDS) {
    raw.exec(
      `INSERT INTO geo_mention_checks
        (id, organization_id, project_id, engine, prompt_id, captured_at, sources, grounding)
       VALUES ('${c.id}', 'o1', 'p1', '${c.engine}', '${c.promptId}',
        ${c.capturedMs}, '${JSON.stringify(c.sources)}',
        '${JSON.stringify(c.grounding)}')`
    );
  }
}

function q(overrides: Partial<GeoShelfPageQuery> = {}): GeoShelfPageQuery {
  return {
    offset: 0,
    limit: 10,
    shelf: "all",
    ticket: "any",
    currentMemberId: null,
    search: null,
    sort: { key: "citations", direction: "desc" },
    ...overrides,
  };
}

describe("geo-shelf store: pg vs D1 oracle", () => {
  async function onBothBackends<T>(run: () => Promise<T>): Promise<[T, T]> {
    usePg();
    await execPg(PG_DDL);
    await seedShelfPg();
    await seedChecksPg();
    const pg = await run();

    const raw = useD1();
    raw.exec(SQLITE_DDL);
    seedShelfSqlite(raw);
    seedChecksSqlite(raw);
    const d1 = await run();

    return [pg, d1];
  }

  const CASES: [string, GeoShelfPageQuery][] = [
    ["default all/any citations desc", q()],
    ["shelf opportunities", q({ shelf: "opportunities" })],
    ["shelf on_shelf", q({ shelf: "on_shelf" })],
    ["shelf unknown", q({ shelf: "unknown" })],
    ["ticket mine mem1", q({ ticket: "mine", currentMemberId: "mem1" })],
    ["ticket unassigned", q({ ticket: "unassigned" })],
    ["ticket closed", q({ ticket: "closed" })],
    [
      "search text alpha",
      q({
        search: { text: "alpha", competitorIds: [], memberIds: [] },
      }),
    ],
    [
      "search competitor c1",
      q({
        search: { text: "zzz", competitorIds: ["c1"], memberIds: [] },
      }),
    ],
    [
      "search member mem1",
      q({
        search: { text: "zzz", competitorIds: [], memberIds: ["mem1"] },
      }),
    ],
    ["sort own asc", q({ sort: { key: "own", direction: "asc" } })],
    ["sort title asc", q({ sort: { key: "title", direction: "asc" } })],
    ["sort ticket asc", q({ sort: { key: "ticket", direction: "asc" } })],
    ["paged limit 2 offset 2", q({ limit: 2, offset: 2 })],
  ];

  it("queryGeoShelfSourcePage returns identical pages and counts", async () => {
    for (const [label, query] of CASES) {
      const [pg, d1] = await onBothBackends(() =>
        queryGeoShelfSourcePage(KEY, query)
      );
      expect({ label, d1 }).toEqual({ label, d1: pg });
    }
  }, 60_000);

  it("queryCitedShelfPages returns identical cited pages", async () => {
    const [pg, d1] = await onBothBackends(() => queryCitedShelfPages(KEY));
    // Row order is engine/url dependent in foldShelfCitationRows; compare
    // sorted for a stable oracle.
    const sortPages = (pages: { url: string }[]) =>
      [...pages].sort((a, b) => a.url.localeCompare(b.url));
    expect(sortPages(d1)).toEqual(sortPages(pg));
    expect(pg.length).toBeGreaterThan(0);
  }, 60_000);

  it("listGeoShelfSourceUrls and citation states match", async () => {
    const [pgUrls, d1Urls] = await onBothBackends(() =>
      listGeoShelfSourceUrls(KEY)
    );
    expect(d1Urls.sort()).toEqual(pgUrls.sort());

    const [pgStates, d1States] = await onBothBackends(() =>
      listGeoShelfCitationStates(KEY)
    );
    const byId = (rows: { id: string }[]) =>
      [...rows].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(d1States)).toEqual(byId(pgStates));
  }, 60_000);

  it("insertGeoShelfSources persists and dedupes identically", async () => {
    const make = (id: string, url: string): GeoShelfSource => ({
      id,
      url,
      domain: "new.com",
      title: `New ${id}`,
      kind: "listicle",
      ownership: "third_party",
      origin: "scan",
      fetchStatus: "ok",
      lastFetchedAt: T0,
      citations: cites(0),
      placements: [],
      opportunity: null,
      createdByUserId: "u1",
      createdAt: T0,
      updatedAt: T0,
    });
    const run = async () => {
      const inserted = await insertGeoShelfSources(KEY, [
        make("n1", "https://new.com/a"),
        make("n2", "https://new.com/b"),
        // conflicts with s1's unique (projectId, url) key -> skipped
        make("n3", "https://listicle.com/best"),
      ]);
      const urls = await listGeoShelfSourceUrls(KEY);
      return {
        inserted: inserted.map((s) => s.id).sort(),
        urls: urls.sort(),
      };
    };
    const [pg, d1] = await onBothBackends(run);
    expect(d1).toEqual(pg);
    // The post-insert select-back returns the pre-existing conflict row too.
    expect(pg.inserted).toEqual(["n1", "n2", "s1"]);
    expect(pg.urls).toContain("https://new.com/a");
  }, 60_000);

  it("updateGeoShelfCitations lands the same rows through runTx", async () => {
    const run = async () => {
      await updateGeoShelfCitations(KEY, [
        {
          id: "s1",
          citations: { ...cites(42) },
          title: "Better AI tools",
        },
        { id: "s3", citations: { ...cites(11) }, title: null },
      ]);
      const states = await listGeoShelfCitationStates(KEY);
      return [...states].sort((a, b) => a.id.localeCompare(b.id));
    };
    const [pg, d1] = await onBothBackends(run);
    expect(d1).toEqual(pg);
  }, 60_000);

  it("patchGeoShelfSource reads + writes under the lock identically", async () => {
    const run = async () => {
      const updated = await patchGeoShelfSource(
        KEY,
        () => [],
        "s2",
        (cur) => ({
          ...cur,
          title: "Patched Review",
        })
      );
      const urls = await listGeoShelfSourceUrls(KEY);
      return { updated, urls: urls.sort() };
    };
    const [pg, d1] = await onBothBackends(run);
    expect(d1).toEqual(pg);
    expect(pg.updated?.title).toBe("Patched Review");
  }, 60_000);
});

afterAll(() => {
  clearD1Binding();
});
