import { isD1 } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import { geoMentionChecks } from "@notra/db/schema";
import { sql } from "drizzle-orm";

import { GEO_SHELF_CITATION_WINDOW_DAYS } from "@/constants/geo-shelf";
import { foldShelfCitationRows } from "@/lib/geo-shelf/citations";
import type { GeoShelfDbExecutor } from "@/lib/geo-shelf/store";

import type {
  GeoShelfCitedPage,
  GeoShelfStoreKey,
} from "../../types/geo-shelf";

interface CitedSourceSqlRow {
  url: string | null;
  title: string | null;
  window_count: number | string | null;
  total_count: number | string | null;
  // pg array_agg gives a real array; D1 json_group_array gives JSON text.
  prompt_ids: string[] | string | null;
  engines: string[] | string | null;
  check_ids: string[] | string | null;
  window_check_ids: string[] | string | null;
  // pg timestamptz gives a Date; D1 timestamp_ms gives epoch ms.
  first_cited_at: Date | string | number | null;
  last_cited_at: Date | string | number | null;
}

function toCount(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toStringList(value: string[] | string | null | undefined): string[] {
  let list = value;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list) as string[];
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) {
    return [];
  }
  return list.filter((entry) => typeof entry === "string" && entry.length > 0);
}

/**
 * Unique cited pages for a project: one row per mention-check URL, counting
 * a check once even when the same URL is in both `sources` and grounding.
 *
 * The lateral JSONB unnest scans the project's whole mention-check history
 * because `total_count` is shown as "All time". The cost grows linearly with
 * history; materialising a per-source all-time counter in the scan-completion
 * job would let this query be bounded to the citation window.
 */
export async function queryCitedShelfPages(
  key: GeoShelfStoreKey,
  executor: GeoShelfDbExecutor = db
): Promise<GeoShelfCitedPage[]> {
  const windowFrom = new Date(
    Date.now() - GEO_SHELF_CITATION_WINDOW_DAYS * 86_400_000
  );
  const onD1 = isD1(db);
  const windowFromMs = windowFrom.getTime();
  const sourcesJson = onD1
    ? sql`case
        when json_type(${geoMentionChecks.sources}) = 'array'
        then ${geoMentionChecks.sources}
        else '[]'
      end`
    : sql`case
        when jsonb_typeof(${geoMentionChecks.sources}) = 'array'
        then ${geoMentionChecks.sources}
        else '[]'::jsonb
      end`;
  const groundingJson = onD1
    ? sql`case
        when json_type(${geoMentionChecks.grounding}, '$.sources') = 'array'
        then json_extract(${geoMentionChecks.grounding}, '$.sources')
        else '[]'
      end`
    : sql`case
        when jsonb_typeof(${geoMentionChecks.grounding}->'sources') = 'array'
        then ${geoMentionChecks.grounding}->'sources'
        else '[]'::jsonb
      end`;

  if (onD1) {
    // Same result set as the pg arm: `cross join lateral + union all` becomes
    // a UNION ALL of two `cross join json_each` legs (SQLite table-valued
    // functions may only correlate directly in FROM), `distinct on` becomes a
    // GROUP BY with min(title) (pg's `title nulls last` ascending picks the
    // same row), `array_agg` becomes `json_group_array` parsed client-side,
    // and captured_at is integer ms so the window compares raw numbers.
    const rows = (await (
      executor as unknown as {
        all(q: unknown): Promise<unknown[]>;
      }
    ).all(sql`
      with listed as (
        select
          ${geoMentionChecks.id} as check_id,
          ${geoMentionChecks.engine} as engine,
          ${geoMentionChecks.promptId} as prompt_id,
          ${geoMentionChecks.capturedAt} as captured_at,
          e.value->>'url' as url,
          nullif(e.value->>'title', '') as title
        from ${geoMentionChecks}
        cross join json_each(${sourcesJson}) e
        where ${geoMentionChecks.organizationId} = ${key.organizationId}
          and ${geoMentionChecks.projectId} = ${key.projectId}
          and coalesce(e.value->>'url', '') <> ''
        union all
        select
          ${geoMentionChecks.id} as check_id,
          ${geoMentionChecks.engine} as engine,
          ${geoMentionChecks.promptId} as prompt_id,
          ${geoMentionChecks.capturedAt} as captured_at,
          e.value->>'url' as url,
          nullif(e.value->>'title', '') as title
        from ${geoMentionChecks}
        cross join json_each(${groundingJson}) e
        where ${geoMentionChecks.organizationId} = ${key.organizationId}
          and ${geoMentionChecks.projectId} = ${key.projectId}
          and coalesce(e.value->>'url', '') <> ''
      ),
      unique_check_urls as (
        select
          check_id,
          engine,
          prompt_id,
          captured_at,
          url,
          min(title) as title
        from listed
        group by check_id, engine, prompt_id, captured_at, url
      )
      select
        url,
        (select u.title from unique_check_urls u
          where u.url = urls.url and u.title is not null
          order by u.captured_at desc limit 1) as title,
        count(*) filter (where captured_at >= ${windowFromMs}) as window_count,
        count(*) as total_count,
        json_group_array(distinct prompt_id) as prompt_ids,
        json_group_array(distinct engine) as engines,
        json_group_array(distinct check_id) as check_ids,
        json_group_array(distinct check_id) filter (where captured_at >= ${windowFromMs}) as window_check_ids,
        min(captured_at) as first_cited_at,
        max(captured_at) as last_cited_at
      from unique_check_urls urls
      group by url
    `)) as CitedSourceSqlRow[];

    const pages = rows.flatMap((row) => {
      if (!row.url || row.first_cited_at == null || row.last_cited_at == null) {
        return [];
      }
      return [
        {
          url: row.url,
          title: row.title,
          windowCount: toCount(row.window_count),
          totalCount: toCount(row.total_count),
          promptIds: toStringList(row.prompt_ids),
          engines: toStringList(row.engines),
          checkIds: toStringList(row.check_ids),
          windowCheckIds: toStringList(row.window_check_ids),
          // D1 timestamp_ms columns come back as epoch milliseconds.
          firstCitedAt: new Date(Number(row.first_cited_at)),
          lastCitedAt: new Date(Number(row.last_cited_at)),
        },
      ];
    });
    return foldShelfCitationRows(pages);
  }

  const result = await executor.execute(sql`
    with listed as (
      select
        ${geoMentionChecks.id} as check_id,
        ${geoMentionChecks.engine} as engine,
        ${geoMentionChecks.promptId} as prompt_id,
        ${geoMentionChecks.capturedAt} as captured_at,
        listed.src->>'url' as url,
        nullif(listed.src->>'title', '') as title
      from ${geoMentionChecks}
      cross join lateral (
        select value as src from jsonb_array_elements(${sourcesJson})
        union all
        select value as src from jsonb_array_elements(${groundingJson})
      ) listed
      where ${geoMentionChecks.organizationId} = ${key.organizationId}
        and ${geoMentionChecks.projectId} = ${key.projectId}
        and coalesce(listed.src->>'url', '') <> ''
    ),
    unique_check_urls as (
      select distinct on (check_id, url)
        check_id,
        engine,
        prompt_id,
        captured_at,
        url,
        title
      from listed
      order by check_id, url, title nulls last
    )
    select
      url,
      (array_agg(title order by captured_at desc) filter (where title is not null))[1] as title,
      count(*) filter (where captured_at >= ${windowFrom})::int as window_count,
      count(*)::int as total_count,
      array_agg(distinct prompt_id) as prompt_ids,
      array_agg(distinct engine) as engines,
      array_agg(distinct check_id) as check_ids,
      array_agg(distinct check_id) filter (where captured_at >= ${windowFrom}) as window_check_ids,
      min(captured_at) as first_cited_at,
      max(captured_at) as last_cited_at
    from unique_check_urls
    group by url
  `);

  const rows = (result.rows as CitedSourceSqlRow[]).flatMap((row) => {
    if (!row.url || !row.first_cited_at || !row.last_cited_at) {
      return [];
    }
    return [
      {
        url: row.url,
        title: row.title,
        windowCount: toCount(row.window_count),
        totalCount: toCount(row.total_count),
        promptIds: toStringList(row.prompt_ids),
        engines: toStringList(row.engines),
        checkIds: toStringList(row.check_ids),
        windowCheckIds: toStringList(row.window_check_ids),
        firstCitedAt: new Date(row.first_cited_at),
        lastCitedAt: new Date(row.last_cited_at),
      },
    ];
  });

  return foldShelfCitationRows(rows);
}
