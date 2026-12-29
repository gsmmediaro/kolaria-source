import "server-only";
import { isD1 } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import { posts } from "@notra/db/schema";
import { and, eq, gte, lt, sql, type SQL } from "drizzle-orm";

import type { ContentPublishingMetricsData } from "@/types/dashboard";
import { buildContentPublishingMetrics } from "@/utils/content-publishing-metrics";

import { getUtcYearRange } from "./content-calendar";

export async function getContentPublishingMetrics(
  organizationId: string
): Promise<ContentPublishingMetricsData> {
  const { startDate: yearStart, endDate: nextYearStart } = getUtcYearRange();

  const onD1 = isD1(db);
  // created_at is epoch ms on D1: strftime over seconds; to_char on pg.
  const dayExpr = onD1
    ? sql<string>`strftime('%Y-%m-%d', ${posts.createdAt} / 1000, 'unixepoch')`
    : sql<string>`to_char(${posts.createdAt}, 'YYYY-MM-DD')`;
  const countExpr = (expr: SQL) =>
    onD1 ? sql<number>`${expr}` : sql<number>`${expr}::int`;

  const dailyCounts = await db
    .select({
      day: dayExpr,
      drafts: countExpr(
        sql`count(*) filter (where ${posts.status} <> 'published')`
      ),
      strictDrafts: countExpr(
        sql`count(*) filter (where ${posts.status} = 'draft')`
      ),
      published: countExpr(
        sql`count(*) filter (where ${posts.status} = 'published')`
      ),
    })
    .from(posts)
    .where(
      and(
        eq(posts.organizationId, organizationId),
        gte(posts.createdAt, yearStart),
        lt(posts.createdAt, nextYearStart)
      )
    )
    .groupBy(dayExpr);

  return buildContentPublishingMetrics(dailyCounts, yearStart, nextYearStart);
}
