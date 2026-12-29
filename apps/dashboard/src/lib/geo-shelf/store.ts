import { GEO_SHELF_ROOT_URL_PATTERN_SOURCE } from "@notra/db/constants/geo-shelf";
import { isD1, runTx, withSerialized } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import { geoShelfSources } from "@notra/db/schema";
import { geoShelfSourceSchema } from "@notra/schemas/dashboard/geo-shelf";
import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";

import { GEO_SHELF_CITATION_INSERT_CHUNK } from "@/constants/geo-shelf";

import type {
  GeoShelfCitationState,
  GeoShelfCitationSummary,
  GeoShelfPageQuery,
  GeoShelfSearchQuery,
  GeoShelfSource,
  GeoShelfSourcePage,
  GeoShelfStoreKey,
} from "../../types/geo-shelf";

type GeoShelfSourceRow = typeof geoShelfSources.$inferSelect;

/** `db` or an open transaction, so a citation sync can hold its project lock. */
export type GeoShelfDbExecutor =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

function toSource(row: GeoShelfSourceRow): GeoShelfSource {
  return geoShelfSourceSchema.parse({
    id: row.id,
    url: row.url,
    domain: row.domain,
    title: row.title,
    kind: row.kind,
    ownership: row.ownership,
    origin: row.origin,
    fetchStatus: row.fetchStatus,
    lastFetchedAt: row.lastFetchedAt?.toISOString() ?? null,
    citations: row.citations,
    placements: row.placements,
    opportunity: row.opportunity,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function toRow(source: GeoShelfSource, key: GeoShelfStoreKey) {
  return {
    id: source.id,
    organizationId: key.organizationId,
    projectId: key.projectId,
    url: source.url,
    domain: source.domain,
    title: source.title,
    kind: source.kind,
    ownership: source.ownership,
    origin: source.origin,
    fetchStatus: source.fetchStatus,
    lastFetchedAt: source.lastFetchedAt ? new Date(source.lastFetchedAt) : null,
    citations: source.citations,
    placements: source.placements,
    opportunity: source.opportunity,
    createdByUserId: source.createdByUserId,
    createdAt: new Date(source.createdAt),
    updatedAt: new Date(source.updatedAt),
  };
}

function scopeWhere(key: GeoShelfStoreKey) {
  return and(
    eq(geoShelfSources.organizationId, key.organizationId),
    eq(geoShelfSources.projectId, key.projectId)
  );
}

/**
 * Scan rows stored before homepages were excluded from the citation sync stay
 * in the table but out of every read, so the shelf never lists a bare domain.
 */
/**
 * D1 has no REGEXP operator, so the root-URL pattern
 * `^https?://[^/?#]+/?$` is spelled out with glob/instr arithmetic over the
 * part of the URL after `://`.
 */
function hideScanRootUrls(): SQL {
  if (!isD1(db)) {
    return sql`not (${geoShelfSources.origin} = 'scan' and ${geoShelfSources.url} ~ ${GEO_SHELF_ROOT_URL_PATTERN_SOURCE})`;
  }
  const rest = sql`substr(${geoShelfSources.url}, instr(${geoShelfSources.url}, '://') + 3)`;
  return sql`not (${geoShelfSources.origin} = 'scan' and (
    (${geoShelfSources.url} glob 'http://*' or ${geoShelfSources.url} glob 'https://*')
    and length(${rest}) > 0
    and instr(${rest}, '?') = 0
    and instr(${rest}, '#') = 0
    and instr(rtrim(${rest}, '/'), '/') = 0
    and length(${rest}) - length(rtrim(${rest}, '/')) <= 1
  ))`;
}

function visibleScopeWhere(key: GeoShelfStoreKey) {
  return and(scopeWhere(key), hideScanRootUrls());
}

const placements = geoShelfSources.placements;
const opportunityStatus = sql`${geoShelfSources.opportunity}->>'status'`;
const OPEN_TICKET = sql`${opportunityStatus} in ('open', 'in_progress')`;

// Lazy functions, not module consts: `isD1` only resolves once the
// request-scoped binding is set, which is after module load. `@>` and
// `jsonb_path_*` are pg-only; the D1 arm probes the same arrays with
// `json_each`. `json_type(..) = 'null'` keeps pg's "key present and JSON
// null" semantics (a bare `->> is null` would also match a missing key).
function ownPresent(): SQL {
  return isD1(db)
    ? sql`exists (select 1 from json_each(${placements}) e where json_type(e.value, '$.competitorId') = 'null' and e.value ->> 'status' = 'present')`
    : sql`${placements} @> '[{"competitorId":null,"status":"present"}]'::jsonb`;
}
function ownUnknown(): SQL {
  return isD1(db)
    ? sql`exists (select 1 from json_each(${placements}) e where json_type(e.value, '$.competitorId') = 'null' and e.value ->> 'status' = 'unknown')`
    : sql`${placements} @> '[{"competitorId":null,"status":"unknown"}]'::jsonb`;
}
function hasOwnPlacement(): SQL {
  return isD1(db)
    ? sql`exists (select 1 from json_each(${placements}) e where json_type(e.value, '$.competitorId') = 'null')`
    : sql`jsonb_path_exists(${placements}, '$[*] ? (@.competitorId == null)')`;
}
function competitorPresent(): SQL {
  return isD1(db)
    ? sql`exists (select 1 from json_each(${placements}) e where e.value ->> 'competitorId' is not null and e.value ->> 'status' = 'present')`
    : sql`jsonb_path_exists(${placements}, '$[*] ? (@.competitorId != null && @.status == "present")')`;
}

/** SQL twin of `matchesShelfSourceFilter` in `utils/geo-shelf-live-query`. */
function shelfFilterWhere(shelf: GeoShelfPageQuery["shelf"]): SQL | undefined {
  switch (shelf) {
    case "opportunities":
      return sql`(${geoShelfSources.ownership} = 'third_party' and not ${ownPresent()} and ${competitorPresent()})`;
    case "on_shelf":
      return ownPresent();
    case "unknown":
      return sql`(not ${hasOwnPlacement()} or ${ownUnknown()} or ${geoShelfSources.fetchStatus} in ('blocked', 'pending'))`;
    default:
      return undefined;
  }
}

/** SQL twin of `matchesTicketSourceFilter`. */
function ticketFilterWhere(
  ticket: GeoShelfPageQuery["ticket"],
  currentMemberId: string | null
): SQL | undefined {
  switch (ticket) {
    case "open":
      return sql`${opportunityStatus} = 'open'`;
    case "in_progress":
      return sql`${opportunityStatus} = 'in_progress'`;
    case "mine":
      if (!currentMemberId) {
        return sql`false`;
      }
      // The point of contact falls back to the assignee.
      return sql`(${OPEN_TICKET} and (${geoShelfSources.opportunity}->>'assigneeMemberId' = ${currentMemberId} or coalesce(${geoShelfSources.opportunity}->>'pocMemberId', ${geoShelfSources.opportunity}->>'assigneeMemberId') = ${currentMemberId}))`;
    case "unassigned":
      return sql`(${OPEN_TICKET} and ${geoShelfSources.opportunity}->>'assigneeMemberId' is null)`;
    case "closed":
      return sql`${opportunityStatus} in ('won', 'lost', 'dismissed')`;
    default:
      return undefined;
  }
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function sqlList(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `
  );
}

/** `x ilike ?` on pg; `lower(x) like lower(?) escape '\'` on D1. */
function likeAny(expr: SQL, pattern: string): SQL {
  return isD1(db)
    ? sql`lower(${expr}) like lower(${pattern}) escape '\\'`
    : sql`${expr} ilike ${pattern}`;
}

/** SQL twin of `matchesSourceSearch`. */
function searchWhere(search: GeoShelfSearchQuery | null): SQL | undefined {
  const text = search?.text.trim() ?? "";
  if (!search || text.length === 0) {
    return undefined;
  }
  const pattern = `%${escapeLikePattern(text)}%`;
  const opportunity = geoShelfSources.opportunity;
  const onD1 = isD1(db);
  const matches: SQL[] = [
    likeAny(sql`${geoShelfSources.title}`, pattern),
    likeAny(sql`${geoShelfSources.domain}`, pattern),
    likeAny(sql`${geoShelfSources.url}`, pattern),
    likeAny(sql`${opportunity}->>'notes'`, pattern),
    onD1
      ? sql`exists (select 1 from json_each(${placements}) as placement where placement.value ->> 'status' = 'present' and lower(placement.value ->> 'brandName') like lower(${pattern}) escape '\\')`
      : sql`exists (select 1 from jsonb_array_elements(${placements}) as placement where placement->>'status' = 'present' and placement->>'brandName' ilike ${pattern})`,
  ];
  if (search.competitorIds.length > 0) {
    matches.push(
      onD1
        ? sql`exists (select 1 from json_each(${placements}) as placement where placement.value ->> 'status' = 'present' and placement.value ->> 'competitorId' in (${sqlList(search.competitorIds)}))`
        : sql`exists (select 1 from jsonb_array_elements(${placements}) as placement where placement->>'status' = 'present' and placement->>'competitorId' in (${sqlList(search.competitorIds)}))`
    );
  }
  if (search.memberIds.length > 0) {
    matches.push(
      sql`${opportunity}->>'assigneeMemberId' in (${sqlList(search.memberIds)})`
    );
  }
  return sql`(${sql.join(matches, sql` or `)})`;
}

function pageFilterWhere(query: GeoShelfPageQuery): SQL {
  return (
    and(
      shelfFilterWhere(query.shelf),
      ticketFilterWhere(query.ticket, query.currentMemberId),
      searchWhere(query.search)
    ) ?? sql`true`
  );
}

/** Mirrors the table's client sort values so paging keeps a stable order. */
function sortExpression(key: GeoShelfPageQuery["sort"]["key"]): SQL {
  switch (key) {
    case "title":
      return sql`lower(coalesce(${geoShelfSources.title}, ${geoShelfSources.url}))`;
    case "own":
      // pg: first own placement's status via jsonb_path_query_first.
      // D1: same probe over json_each, array order preserved by `key`.
      return isD1(db)
        ? sql`coalesce((select e.value ->> 'status' from json_each(${placements}) e where json_type(e.value, '$.competitorId') = 'null' order by e.key limit 1), 'unknown')`
        : sql`coalesce(jsonb_path_query_first(${placements}, '$[*] ? (@.competitorId == null).status') #>> '{}', 'unknown')`;
    case "ticket":
      return sql`coalesce(${opportunityStatus}, 'zz')`;
    default:
      return isD1(db)
        ? sql`coalesce(cast(${geoShelfSources.citations}->>'windowCount' as integer), 0)`
        : sql`coalesce((${geoShelfSources.citations}->>'windowCount')::int, 0)`;
  }
}

interface GeoShelfPageCountsRow {
  total: number;
  filtered: number;
  /** pg bool_or -> boolean; D1 max() -> 0/1. */
  has_scan: boolean | 1 | 0;
  untracked: number;
  open: number;
  in_progress: number;
  won: number;
  lost: number;
  dismissed: number;
}

/**
 * One page of shelf sources plus the counts the page chrome needs, filtered,
 * sorted and sliced in Postgres so the payload stays bounded by `limit`.
 */
export async function queryGeoShelfSourcePage(
  key: GeoShelfStoreKey,
  query: GeoShelfPageQuery
): Promise<Omit<GeoShelfSourcePage, "isSampleData">> {
  const filter = pageFilterWhere(query);
  const order = sortExpression(query.sort.key);
  const onD1 = isD1(db);
  // `count(*)::int` -> plain `count(*)` on D1; FILTER works on both (3.30+).
  const countInt = (expr: SQL) =>
    onD1 ? sql<number>`${expr}` : sql<number>`${expr}::int`;
  const filteredCount = (where: SQL | undefined) =>
    countInt(where ? sql`count(*) filter (where ${where})` : sql`count(*)`);
  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(geoShelfSources)
      .where(and(visibleScopeWhere(key), filter))
      .orderBy(
        query.sort.direction === "asc" ? asc(order) : desc(order),
        asc(geoShelfSources.id)
      )
      .limit(query.limit + 1)
      .offset(query.offset),
    db
      .select({
        total: filteredCount(undefined),
        filtered: filteredCount(filter),
        // bool_or on pg; max() over a 0/1 comparison on D1.
        has_scan: onD1
          ? sql<boolean>`coalesce(max(${geoShelfSources.origin} = 'scan'), 0)`
          : sql<boolean>`coalesce(bool_or(${geoShelfSources.origin} = 'scan'), false)`,
        untracked: filteredCount(
          sql`${filter} and ${opportunityStatus} is null`
        ),
        open: filteredCount(sql`${filter} and ${opportunityStatus} = 'open'`),
        in_progress: filteredCount(
          sql`${filter} and ${opportunityStatus} = 'in_progress'`
        ),
        won: filteredCount(sql`${filter} and ${opportunityStatus} = 'won'`),
        lost: filteredCount(sql`${filter} and ${opportunityStatus} = 'lost'`),
        dismissed: filteredCount(
          sql`${filter} and ${opportunityStatus} = 'dismissed'`
        ),
      })
      .from(geoShelfSources)
      .where(visibleScopeWhere(key)),
  ]);
  const count: GeoShelfPageCountsRow = counts[0] ?? {
    total: 0,
    filtered: 0,
    has_scan: false,
    untracked: 0,
    open: 0,
    in_progress: 0,
    won: 0,
    lost: 0,
    dismissed: 0,
  };
  const hasMore = rows.length > query.limit;
  return {
    sources: rows.slice(0, query.limit).map(toSource),
    nextOffset: hasMore ? query.offset + query.limit : null,
    totalCount: count.total,
    filteredCount: count.filtered,
    boardCounts: {
      untracked: count.untracked,
      open: count.open,
      in_progress: count.in_progress,
      won: count.won,
      lost: count.lost,
      dismissed: count.dismissed,
    },
    // pg bool_or gives a real boolean; the D1 max() arm gives 0/1.
    hasScanData: count.has_scan === true || count.has_scan === 1,
  };
}

/** Only what the citation sync compares, instead of every full source row. */
export async function listGeoShelfCitationStates(
  key: GeoShelfStoreKey,
  executor: GeoShelfDbExecutor = db
): Promise<GeoShelfCitationState[]> {
  return await executor
    .select({
      id: geoShelfSources.id,
      url: geoShelfSources.url,
      title: geoShelfSources.title,
      citations: geoShelfSources.citations,
    })
    .from(geoShelfSources)
    .where(scopeWhere(key));
}

export async function listPersistedGeoShelfSources(
  key: GeoShelfStoreKey
): Promise<GeoShelfSource[]> {
  const rows = await db
    .select()
    .from(geoShelfSources)
    .where(visibleScopeWhere(key))
    // `id` breaks ties: batched writes share an `updated_at` timestamp.
    .orderBy(desc(geoShelfSources.updatedAt), desc(geoShelfSources.id));
  return rows.map(toSource);
}

/** Only the URLs, for duplicate checks that canonicalize in application code. */
export async function listGeoShelfSourceUrls(
  key: GeoShelfStoreKey
): Promise<string[]> {
  const rows = await db
    .select({ url: geoShelfSources.url })
    .from(geoShelfSources)
    .where(scopeWhere(key));
  return rows.map((row) => row.url);
}

export async function insertGeoShelfSource(
  key: GeoShelfStoreKey,
  source: GeoShelfSource
): Promise<GeoShelfSource> {
  const [inserted] = await db
    .insert(geoShelfSources)
    .values(toRow(source, key))
    .returning();
  if (!inserted) {
    throw new Error("Failed to persist GEO shelf source");
  }
  return toSource(inserted);
}

export async function insertGeoShelfSources(
  key: GeoShelfStoreKey,
  sources: GeoShelfSource[],
  executor: GeoShelfDbExecutor = db
): Promise<GeoShelfSource[]> {
  if (sources.length === 0) {
    return [];
  }
  const persisted: GeoShelfSource[] = [];
  for (
    let index = 0;
    index < sources.length;
    index += GEO_SHELF_CITATION_INSERT_CHUNK
  ) {
    const chunk = sources.slice(index, index + GEO_SHELF_CITATION_INSERT_CHUNK);
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- sequential chunks bound database concurrency
    await executor
      .insert(geoShelfSources)
      .values(chunk.map((source) => toRow(source, key)))
      .onConflictDoNothing({
        target: [geoShelfSources.projectId, geoShelfSources.url],
      });
    if (isD1(db) && executor !== db) {
      // Inside runTx the executor is a batch recorder: reads throw, so the
      // inputs are returned as the persisted rows. The surrounding
      // withSerialized lease rules out a concurrent writer, and `toInsert`
      // only holds URLs absent from `stored`, so conflicts cannot happen.
      persisted.push(...chunk);
      continue;
    }
    const rows = await executor
      .select()
      .from(geoShelfSources)
      .where(
        and(
          scopeWhere(key),
          inArray(
            geoShelfSources.url,
            chunk.map((source) => source.url)
          )
        )
      );
    persisted.push(...rows.map(toSource));
  }
  return persisted;
}

export async function updateGeoShelfCitations(
  key: GeoShelfStoreKey,
  updates: {
    id: string;
    citations: GeoShelfCitationSummary;
    title: string | null;
  }[],
  executor?: GeoShelfDbExecutor
): Promise<void> {
  if (updates.length === 0) {
    return;
  }
  if (!executor) {
    await runTx(db, (tx) => updateGeoShelfCitations(key, updates, tx));
    return;
  }
  // One statement per chunk instead of one UPDATE per changed source. Chunking
  // keeps us under Postgres's bind-parameter limit (~21k rows at 3 params each).
  // D1 has no `UPDATE ... FROM` with aliased column lists, so it records one
  // UPDATE per row into the same atomic batch().
  if (isD1(db)) {
    const updatedAt = Date.now();
    for (const update of updates) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- batch recorder collects, does not round-trip
      await executor.execute(sql`
        update ${geoShelfSources}
        set citations = ${JSON.stringify(update.citations)},
          title = coalesce(${geoShelfSources.title}, ${update.title}),
          updated_at = ${updatedAt}
        where id = ${update.id}
          and organization_id = ${key.organizationId}
          and project_id = ${key.projectId}
      `);
    }
    return;
  }
  for (
    let index = 0;
    index < updates.length;
    index += GEO_SHELF_CITATION_INSERT_CHUNK
  ) {
    const chunk = updates.slice(index, index + GEO_SHELF_CITATION_INSERT_CHUNK);
    const values = sql.join(
      chunk.map(
        (update) =>
          sql`(${update.id}::text, ${JSON.stringify(update.citations)}::jsonb, ${update.title}::text)`
      ),
      sql`, `
    );
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one transaction connection executes queries serially
    await executor.execute(sql`
      update ${geoShelfSources} as target
      set citations = incoming.citations,
        title = coalesce(target.title, incoming.title),
        updated_at = now() at time zone 'utc'
      from (values ${values}) as incoming(id, citations, title)
      where target.id = incoming.id
        and target.organization_id = ${key.organizationId}
        and target.project_id = ${key.projectId}
    `);
  }
}

export async function patchGeoShelfSource(
  key: GeoShelfStoreKey,
  seed: () => GeoShelfSource[],
  sourceId: string,
  update: (current: GeoShelfSource) => GeoShelfSource
): Promise<GeoShelfSource | null> {
  return await withSerialized(
    db,
    `geo-shelf-source:${key.projectId}:${sourceId}`,
    async (tx) => {
      const [row] = await tx
        .select()
        .from(geoShelfSources)
        .where(and(scopeWhere(key), eq(geoShelfSources.id, sourceId)))
        .limit(1);
      const current = row
        ? toSource(row)
        : (seed().find((candidate) => candidate.id === sourceId) ?? null);
      if (!current) {
        return null;
      }

      const next = geoShelfSourceSchema.parse(update(current));
      if (!row) {
        const [inserted] = await tx
          .insert(geoShelfSources)
          .values(toRow(next, key))
          .returning();
        return inserted ? toSource(inserted) : null;
      }

      const [updated] = await tx
        .update(geoShelfSources)
        .set(toRow(next, key))
        .where(and(scopeWhere(key), eq(geoShelfSources.id, sourceId)))
        .returning();
      return updated ? toSource(updated) : null;
    }
  );
}
