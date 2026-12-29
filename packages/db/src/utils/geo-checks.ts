import {
  and,
  desc,
  eq,
  gte,
  inArray,
  ilike,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm";

import { GEO_CHECK_AGGREGATE_CACHE } from "../constants/geo-check-cache";
import { GEO_CHECK_ENGLISH_LANGUAGES } from "../constants/geo-checks";
import { isD1 } from "../d1/exec";
import { db } from "../drizzle";
import { geoMentionChecks, geoScans, geoSettings } from "../schema";
import type {
  GeoCheckCompetitorPromptRow,
  GeoCheckCompetitorPromptSummaryRow,
  GeoCheckCompetitorShareRow,
  GeoCheckCompetitorShareTimeseriesRow,
  GeoCheckCompetitorShareTrendRow,
  GeoCheckCompetitorTimeseriesRow,
  GeoCheckFilterOptions,
  GeoCheckInsertSummary,
  GeoCheckLanguageShareRow,
  GeoCheckLanguageShareTrendRow,
  GeoCheckOverviewRow,
  GeoCheckPromptHistoryQuery,
  GeoCheckPromptHistoryRow,
  GeoCheckPromptResultRow,
  GeoCheckPromptSummaryRow,
  GeoCheckPromptSummaryQuery,
  GeoCheckScanComparison,
  GeoCheckScanComparisonInput,
  GeoCheckScanComparisonRow,
  GeoCheckScope,
  GeoCheckSequenceResultRow,
  GeoCheckTimeseriesRow,
  GeoCheckWindow,
  GeoCheckWindowInput,
  GeoCheckWrite,
} from "../types/geo-checks";
import type {
  GeoSentimentCursor,
  GeoSentimentRow,
} from "../types/geo-sentiment";
import { parseGeoCheckGrounding } from "./geo-grounding";

export async function queryGeoCheckSentiment(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined
): Promise<GeoSentimentRow[]> {
  // captured_at is timestamp without time zone; writers persist UTC wall time.
  const day = dayExpr();
  const rows = await db
    .select({
      day,
      engine: geoMentionChecks.engine,
      totalChecks: countInt(sql`count(*)`),
      mentions: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned})`
      ),
      positive: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned} and ${geoMentionChecks.sentiment} = 'positive')`
      ),
      neutral: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned} and ${geoMentionChecks.sentiment} = 'neutral')`
      ),
      negative: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned} and ${geoMentionChecks.sentiment} = 'negative')`
      ),
      lastCheckedAt: isoExpr(sql`max(${geoMentionChecks.capturedAt})`),
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(
      and(
        mentionFilters(scope, window, {
          sequences: "single",
          englishOnly: true,
        }),
        eq(geoMentionChecks.turn, 0)
      )
    )
    .groupBy(day, geoMentionChecks.engine)
    .orderBy(day, geoMentionChecks.engine);
  return rows;
}

export function queryGeoSentimentBrand(scope: GeoCheckScope) {
  return db.query.geoSettings.findFirst({
    columns: { companyName: true },
    where: and(
      eq(geoSettings.projectId, scope.projectId ?? ""),
      eq(geoSettings.organizationId, scope.organizationId)
    ),
  });
}

export async function queryGeoCheckSentimentEvidence(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  limit: number,
  cursor?: GeoSentimentCursor
) {
  return db
    .select({
      id: geoMentionChecks.id,
      scanId: geoMentionChecks.scanId,
      promptId: geoMentionChecks.promptId,
      prompt: geoMentionChecks.prompt,
      engine: geoMentionChecks.engine,
      language: geoMentionChecks.language,
      capturedAt: geoMentionChecks.capturedAt,
      answer: geoMentionChecks.answer,
      excerpt: geoMentionChecks.excerpt,
    })
    .from(geoMentionChecks)
    .where(
      and(
        mentionFilters(scope, window, {
          sequences: "single",
          englishOnly: true,
        }),
        eq(geoMentionChecks.mentioned, true),
        eq(geoMentionChecks.sentiment, "negative"),
        eq(geoMentionChecks.turn, 0),
        cursor
          ? eq(
              geoMentionChecks.projectId,
              cursor.projectId ?? scope.projectId ?? ""
            )
          : undefined,
        cursor
          ? or(
              lt(geoMentionChecks.capturedAt, new Date(cursor.capturedAt)),
              and(
                eq(geoMentionChecks.capturedAt, new Date(cursor.capturedAt)),
                lt(geoMentionChecks.id, cursor.id)
              )
            )
          : undefined
      )
    )
    .orderBy(desc(geoMentionChecks.capturedAt), desc(geoMentionChecks.id))
    .limit(limit);
}

export async function queryGeoSentimentAnalysisSnapshot(
  scope: GeoCheckScope,
  window: GeoCheckWindow
) {
  const snapshotWhere = and(
    mentionFilters(scope, window, {
      sequences: "single",
      englishOnly: true,
    }),
    eq(geoMentionChecks.turn, 0),
    eq(geoMentionChecks.mentioned, true),
    inArray(geoMentionChecks.sentiment, ["positive", "negative"])
  );

  if (isD1(db)) {
    // No md5/string_agg on SQLite: hash the same ordered rows in JS. See
    // d1ContentHash. Answers move into memory, which the aggregate cache
    // already amortizes on pg.
    const rows = await db
      .select({
        id: geoMentionChecks.id,
        answer: geoMentionChecks.answer,
        prompt: geoMentionChecks.prompt,
        sentiment: geoMentionChecks.sentiment,
        engine: geoMentionChecks.engine,
        capturedAt: geoMentionChecks.capturedAt,
      })
      .from(geoMentionChecks)
      .$withCache(GEO_CHECK_AGGREGATE_CACHE)
      .where(snapshotWhere)
      .orderBy(geoMentionChecks.id);
    const fingerprint = d1ContentHash(
      rows.map((r) =>
        JSON.stringify([
          r.id,
          r.answer,
          r.prompt,
          r.sentiment,
          r.engine,
          r.capturedAt instanceof Date
            ? r.capturedAt.toISOString()
            : String(r.capturedAt),
        ])
      )
    );
    const latest = rows.reduce<Date | null>((acc, r) => {
      const d = r.capturedAt instanceof Date ? r.capturedAt : null;
      return d && (!acc || d > acc) ? d : acc;
    }, null);
    return {
      fingerprint,
      eligible: rows.length,
      latestCapturedAt: latest ? latest.toISOString() : null,
    };
  }

  const [row] = await db
    .select({
      fingerprint: sql<string>`md5(coalesce(string_agg(md5(jsonb_build_array(${geoMentionChecks.id}, ${geoMentionChecks.answer}, ${geoMentionChecks.prompt}, ${geoMentionChecks.sentiment}, ${geoMentionChecks.engine}, ${geoMentionChecks.capturedAt})::text), '' order by ${geoMentionChecks.id}), ''))`,
      eligible: sql<number>`count(*)::int`,
      latestCapturedAt: sql<
        string | null
      >`to_char(max(${geoMentionChecks.capturedAt}), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(snapshotWhere);
  if (!row) {
    throw new Error("Sentiment snapshot returned no aggregate");
  }
  return row;
}

export async function queryGeoSentimentAnalysisSample(
  scope: GeoCheckScope,
  window: GeoCheckWindow,
  limitPerPolarity: number,
  answerChars: number
) {
  const d1 = isD1(db);
  // left() is pg-only; substr is SQLite. md5(id) gives a deterministic but
  // unsorted sample on pg; ids are uuids, so ordering by id is equally
  // deterministic and unsorted on D1.
  const groups = await Promise.all(
    ["positive", "negative"].map((sentiment) =>
      db
        .select({
          id: geoMentionChecks.id,
          sentiment: geoMentionChecks.sentiment,
          answer: d1
            ? sql<string>`substr(${geoMentionChecks.answer}, 1, ${answerChars})`
            : sql<string>`left(${geoMentionChecks.answer}, ${answerChars})`,
          prompt: d1
            ? sql<string>`substr(${geoMentionChecks.prompt}, 1, 500)`
            : sql<string>`left(${geoMentionChecks.prompt}, 500)`,
          engine: geoMentionChecks.engine,
          capturedAt: isoExpr(geoMentionChecks.capturedAt as unknown as SQL),
        })
        .from(geoMentionChecks)
        .where(
          and(
            mentionFilters(scope, window, {
              sequences: "single",
              englishOnly: true,
            }),
            eq(geoMentionChecks.turn, 0),
            eq(geoMentionChecks.mentioned, true),
            eq(geoMentionChecks.sentiment, sentiment)
          )
        )
        .orderBy(
          ...(d1
            ? [geoMentionChecks.id]
            : [sql`md5(${geoMentionChecks.id})`, geoMentionChecks.id])
        )
        .limit(limitPerPolarity)
    )
  );
  return groups.flat();
}

const CHECK_INSERT_CHUNK = 250;

function toNumber(value: unknown): number {
  return Number(value ?? 0);
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function toDate(value: unknown): Date {
  if (value instanceof Date) {
    return value;
  }
  // D1 timestamp_ms columns and aggregates (max/min) come back as epoch-ms
  // numbers; feeding the digit string to new Date() yields Invalid Date.
  if (typeof value === "number") {
    return new Date(value);
  }
  return new Date(String(value));
}

function toDay(value: unknown): string {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return toDate(value).toISOString().slice(0, 10);
}

function scopeWhere(scope: GeoCheckScope): SQL {
  if (scope.projectId) {
    return and(
      eq(geoMentionChecks.organizationId, scope.organizationId),
      eq(geoMentionChecks.projectId, scope.projectId)
    ) as SQL;
  }
  return eq(geoMentionChecks.organizationId, scope.organizationId);
}

const DAY_MS = 86_400_000;

export function toGeoCheckWindow(
  input: GeoCheckWindowInput | undefined
): GeoCheckWindow | undefined {
  if (!input) {
    return;
  }
  if (input.from) {
    const from = new Date(`${input.from}T00:00:00.000Z`);
    const toExclusive = input.to
      ? new Date(new Date(`${input.to}T00:00:00.000Z`).getTime() + DAY_MS)
      : undefined;
    return { from, toExclusive };
  }
  if (input.days === undefined) {
    return;
  }
  // Anchored to the start of the UTC day, like the `from`/`to` branch: a
  // millisecond-precise `now` would make every request a distinct cache key.
  const from = new Date();
  from.setUTCHours(0, 0, 0, 0);
  from.setUTCDate(from.getUTCDate() - input.days);
  return { from };
}

function capturedWithin(window: GeoCheckWindow | undefined): SQL[] {
  if (!window) {
    return [];
  }
  const parts: SQL[] = [];
  if (window.from) {
    parts.push(gte(geoMentionChecks.capturedAt, window.from));
  }
  if (window.toExclusive) {
    parts.push(lt(geoMentionChecks.capturedAt, window.toExclusive));
  }
  return parts;
}

/**
 * Persona conversations are stored as mention checks under synthetic prompt
 * IDs. They have their own page and must not leak into the competitor and
 * language aggregates, which reason about tracked prompts.
 */
const withoutPersonaRows = isNull(geoMentionChecks.personaId);
const withoutPersonaRowsSql = sql`and ${geoMentionChecks.personaId} is null`;
const unnestedCompetitorBrand = sql`unnest(${geoMentionChecks.competitors}) as brand`;

// --- pg/D1 dialect fragments ----------------------------------------------
// count(*): node-postgres returns int8 as a string so the pg side keeps the
// ::int cast; SQLite returns a number already.
function countInt(inner: SQL): SQL<number> {
  return isD1(db) ? sql<number>`${inner}` : sql<number>`${inner}::int`;
}

// A ratio needs escaping integer division on both dialects: pg via ::numeric,
// SQLite via * 1.0. round() itself is portable.
function rateExpr(filter: SQL): SQL<number> {
  return isD1(db)
    ? sql<number>`round(count(*) filter (where ${filter}) * 1.0 / nullif(count(*), 0), 3)`
    : sql<number>`round(count(*) filter (where ${filter})::numeric / nullif(count(*), 0), 3)::float8`;
}

function avgPositionExpr(): SQL<number | null> {
  const inner = sql`avg(${geoMentionChecks.position}) filter (where ${geoMentionChecks.mentioned} and ${geoMentionChecks.position} is not null)`;
  return isD1(db)
    ? sql<number | null>`round(${inner}, 1)`
    : sql<number | null>`round(${inner}, 1)::float8`;
}

// captured_at is timestamp_ms on D1 (epoch ms), so day formatting divides to
// seconds for unixepoch. Both emit 'YYYY-MM-DD' UTC.
function dayExpr(): SQL<string> {
  return isD1(db)
    ? sql<string>`strftime('%Y-%m-%d', ${geoMentionChecks.capturedAt} / 1000, 'unixepoch')`
    : sql<string>`to_char(${geoMentionChecks.capturedAt}, 'YYYY-MM-DD')`;
}

// 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"' as an ISO-Z string on either dialect.
// col is the timestamp column or an aggregate like max(captured_at).
function isoExpr(col: SQL): SQL<string> {
  return isD1(db)
    ? sql<string>`strftime('%Y-%m-%dT%H:%M:%fZ', ${col} / 1000, 'unixepoch')`
    : sql<string>`to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
}

// `@> array[brand]` array-contains = a json_each lookup on the JSON array.
function hasCompetitorBrand(brand: string): SQL {
  return isD1(db)
    ? sql`exists (select 1 from json_each(${geoMentionChecks.competitors}) brand where brand.value = ${brand})`
    : sql`${geoMentionChecks.competitors} @> array[${brand}]::text[]`;
}

// The value column of json_each is "value"; unnest aliases the column itself.
// A function, not a const: isD1() must run after setD1Binding(), not at import.
function competitorBrand(): SQL<string> {
  return isD1(db) ? sql<string>`brand.value` : sql<string>`brand`;
}

// Deterministic content fingerprint for the sentiment snapshot. Postgres
// computes md5(string_agg(md5(...))) in SQL; SQLite has neither, so D1 hashes
// the same ordered rows in JS. The fingerprint is only compared against
// itself across calls, so cross-dialect equality is not required.
function d1ContentHash(parts: readonly string[]): string {
  let h = 5381;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      h = ((h << 5) + h + part.charCodeAt(i)) >>> 0;
    }
    h = ((h << 5) + h + 1) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function mentionOptionFilters(options?: GeoCheckFilterOptions): SQL[] {
  const parts: SQL[] = [];
  if (options?.sequences === "single") {
    parts.push(isNull(geoMentionChecks.sequenceId));
  }
  if (options?.englishOnly) {
    parts.push(
      inArray(geoMentionChecks.language, [...GEO_CHECK_ENGLISH_LANGUAGES])
    );
  }
  return parts;
}

function mentionFilters(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  options?: GeoCheckFilterOptions
): SQL {
  return and(
    scopeWhere(scope),
    ...capturedWithin(window),
    withoutPersonaRows,
    ...mentionOptionFilters(options)
  ) as SQL;
}

export async function insertGeoMentionChecks(
  rows: GeoCheckWrite[]
): Promise<number> {
  const summary = await insertGeoMentionChecksWithSummary(rows);
  return summary.checks;
}

export async function insertGeoMentionChecksWithSummary(
  rows: GeoCheckWrite[]
): Promise<GeoCheckInsertSummary> {
  if (rows.length === 0) {
    return { checks: 0, mentions: 0 };
  }

  let checks = 0;
  let mentions = 0;
  for (let index = 0; index < rows.length; index += CHECK_INSERT_CHUNK) {
    const chunk = rows.slice(index, index + CHECK_INSERT_CHUNK).map((row) => ({
      id: row.id ?? crypto.randomUUID(),
      organizationId: row.organizationId,
      projectId: row.projectId,
      scanId: row.scanId,
      engine: row.engine,
      promptId: row.promptId,
      sequenceId: row.sequenceId ?? null,
      personaId: row.personaId ?? null,
      personaSnapshot: row.personaSnapshot ?? null,
      turn: row.turn ?? 0,
      prompt: row.prompt,
      answer: row.answer,
      mentioned: row.mentioned,
      ownedSourceCited: row.ownedSourceCited,
      position: row.position,
      sentiment: row.sentiment,
      competitors: row.competitors,
      excerpt: row.excerpt,
      grounding: row.grounding,
      language: row.language,
      sources: row.sources ?? [],
      finishReason: row.finishReason,
      promptTokens: row.promptTokens,
      outputTokens: row.outputTokens,
      reasoningTokens: row.reasoningTokens,
      zdrEnforced: row.zdrEnforced ?? null,
      durationMs: row.durationMs ?? null,
      costUsd: row.costUsd ?? null,
      judgeTokens: row.judgeTokens ?? null,
      capturedAt: row.capturedAt,
    }));
    const inserted = await db
      .insert(geoMentionChecks)
      .values(chunk)
      .onConflictDoNothing({
        target: [
          geoMentionChecks.scanId,
          geoMentionChecks.engine,
          geoMentionChecks.promptId,
          geoMentionChecks.turn,
          geoMentionChecks.language,
        ],
      })
      .returning({ mentioned: geoMentionChecks.mentioned });
    checks += inserted.length;
    mentions += inserted.filter((row) => row.mentioned).length;
  }
  return { checks, mentions };
}

export async function queryGeoCheckOverview(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckOverviewRow[]> {
  const visible = sql`${geoMentionChecks.mentioned} or ${geoMentionChecks.ownedSourceCited}`;
  const rows = await db
    .select({
      engine: geoMentionChecks.engine,
      checks: countInt(sql`count(*)`),
      mentions: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned})`
      ),
      mentionRate: rateExpr(sql`${geoMentionChecks.mentioned}`),
      citations: countInt(
        sql`count(*) filter (where ${geoMentionChecks.ownedSourceCited})`
      ),
      visibility: countInt(sql`count(*) filter (where ${visible})`),
      visibilityRate: rateExpr(visible),
      avgPosition: avgPositionExpr(),
      lastCheckedAt: sql<Date>`max(${geoMentionChecks.capturedAt})`,
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(
      mentionFilters(scope, window, { sequences: "single", englishOnly: true })
    )
    .groupBy(geoMentionChecks.engine)
    .orderBy(
      isD1(db)
        ? sql`count(*) filter (where ${visible}) * 1.0 / nullif(count(*), 0) desc`
        : sql`count(*) filter (where ${visible})::numeric / nullif(count(*), 0) desc`
    );

  return rows.map((row) => ({
    engine: row.engine,
    checks: toNumber(row.checks),
    mentions: toNumber(row.mentions),
    mentionRate: toNumber(row.mentionRate),
    citations: toNumber(row.citations),
    visibility: toNumber(row.visibility),
    visibilityRate: toNumber(row.visibilityRate),
    avgPosition: toNullableNumber(row.avgPosition),
    lastCheckedAt: toDate(row.lastCheckedAt),
  }));
}

export async function queryGeoCheckTimeseries(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  options?: GeoCheckFilterOptions
): Promise<GeoCheckTimeseriesRow[]> {
  const day = dayExpr();
  const rows = await db
    .select({
      day,
      engine: geoMentionChecks.engine,
      checks: countInt(sql`count(*)`),
      mentions: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned})`
      ),
      citations: countInt(
        sql`count(*) filter (where ${geoMentionChecks.ownedSourceCited})`
      ),
      visibility: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned} or ${geoMentionChecks.ownedSourceCited})`
      ),
      avgPosition: avgPositionExpr(),
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(
      mentionFilters(scope, window, {
        ...options,
        englishOnly: options?.englishOnly ?? true,
      })
    )
    .groupBy(day, geoMentionChecks.engine)
    .orderBy(day);

  return rows.map((row) => ({
    day: toDay(row.day),
    engine: row.engine,
    checks: toNumber(row.checks),
    mentions: toNumber(row.mentions),
    citations: toNumber(row.citations),
    visibility: toNumber(row.visibility),
    avgPosition: toNullableNumber(row.avgPosition),
  }));
}

const promptResultColumns = {
  promptId: geoMentionChecks.promptId,
  engine: geoMentionChecks.engine,
  prompt: geoMentionChecks.prompt,
  answer: geoMentionChecks.answer,
  mentioned: geoMentionChecks.mentioned,
  ownedSourceCited: geoMentionChecks.ownedSourceCited,
  position: geoMentionChecks.position,
  sentiment: geoMentionChecks.sentiment,
  competitors: geoMentionChecks.competitors,
  excerpt: geoMentionChecks.excerpt,
  grounding: geoMentionChecks.grounding,
  sources: geoMentionChecks.sources,
  finishReason: geoMentionChecks.finishReason,
  promptTokens: geoMentionChecks.promptTokens,
  outputTokens: geoMentionChecks.outputTokens,
  reasoningTokens: geoMentionChecks.reasoningTokens,
  lastCheckedAt: geoMentionChecks.capturedAt,
};

// SQLite has no DISTINCT ON. Rows arrive group-contiguous under the same
// ORDER BY, so keeping the first per group reproduces the pg result.
export function takeFirstPerGroup<TRow>(
  rows: readonly TRow[],
  keyOf: (row: TRow) => string
): TRow[] {
  const seen = new Set<string>();
  const out: TRow[] = [];
  for (const row of rows) {
    const key = keyOf(row);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(row);
    }
  }
  return out;
}

type GeoCheckPromptResultSelect = Omit<
  GeoCheckPromptResultRow,
  "grounding" | "truncated"
> & { grounding: unknown };

function toPromptResultRow(
  row: GeoCheckPromptResultSelect
): GeoCheckPromptResultRow {
  return {
    ...row,
    grounding: parseGeoCheckGrounding(row.grounding),
    truncated: row.finishReason === null ? null : row.finishReason === "length",
  };
}

export async function queryGeoCheckPromptResults(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  limit?: number
): Promise<GeoCheckPromptResultRow[]> {
  // Every field must come from the same newest row per (prompt, engine).
  // Aggregating across the window would pair a current answer with a stale
  // mention flag or position.
  const promptResultWhere = mentionFilters(scope, window, {
    sequences: "single",
    englishOnly: true,
  });
  const promptResultOrder = [
    geoMentionChecks.promptId,
    geoMentionChecks.engine,
    desc(geoMentionChecks.capturedAt),
  ] as const;
  if (isD1(db)) {
    // DISTINCT ON is pg-only; the plain select is group-contiguous, so
    // first-per-group reproduces the newest row per (prompt, engine), and the
    // outer ordering + limit happen in JS.
    const rows = await db
      .select(promptResultColumns)
      .from(geoMentionChecks)
      .where(promptResultWhere)
      .orderBy(...promptResultOrder);
    const deduped = takeFirstPerGroup(
      rows,
      (row) => `${row.promptId}${row.engine}`
    ).sort(
      (left, right) =>
        (right.lastCheckedAt?.getTime() ?? 0) -
          (left.lastCheckedAt?.getTime() ?? 0) ||
        left.promptId.localeCompare(right.promptId) ||
        left.engine.localeCompare(right.engine)
    );
    return deduped.slice(0, limit ?? deduped.length).map(toPromptResultRow);
  }

  const latestPromptResults = db
    .selectDistinctOn(
      [geoMentionChecks.promptId, geoMentionChecks.engine],
      promptResultColumns
    )
    .from(geoMentionChecks)
    .where(promptResultWhere)
    .orderBy(...promptResultOrder)
    .as("latest_geo_prompt_results");

  const orderedQuery = db
    .select()
    .from(latestPromptResults)
    .orderBy(
      desc(latestPromptResults.lastCheckedAt),
      latestPromptResults.promptId,
      latestPromptResults.engine
    );
  const rows =
    limit === undefined ? await orderedQuery : await orderedQuery.limit(limit);

  return rows.map(toPromptResultRow);
}

/**
 * Loads one check by primary key. The organization filter is the authorization
 * boundary: a check id from another organization resolves to `null`.
 */
export async function queryGeoCheckById(
  checkId: string,
  organizationId: string,
  projectId?: string
): Promise<GeoCheckPromptResultRow | null> {
  const [row] = await db
    .select(promptResultColumns)
    .from(geoMentionChecks)
    .where(
      and(
        eq(geoMentionChecks.id, checkId),
        eq(geoMentionChecks.organizationId, organizationId),
        projectId ? eq(geoMentionChecks.projectId, projectId) : undefined
      )
    )
    .limit(1);

  return row ? toPromptResultRow(row) : null;
}

export async function queryGeoCheckPromptSummaries(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  query?: GeoCheckPromptSummaryQuery
): Promise<GeoCheckPromptSummaryRow[]> {
  // Deliberately omits answer/grounding/sources/token counts: the list only
  // needs mention state, and those columns dominate the payload size.
  const summaryColumns = {
    checkId: geoMentionChecks.id,
    promptId: geoMentionChecks.promptId,
    engine: geoMentionChecks.engine,
    prompt: geoMentionChecks.prompt,
    mentioned: geoMentionChecks.mentioned,
    ownedSourceCited: geoMentionChecks.ownedSourceCited,
    position: geoMentionChecks.position,
    sentiment: geoMentionChecks.sentiment,
    competitors: geoMentionChecks.competitors,
    lastCheckedAt: geoMentionChecks.capturedAt,
  };
  const summaryWhere = mentionFilters(scope, window, {
    sequences: "single",
    englishOnly: true,
  });
  const summaryOrder = [
    geoMentionChecks.promptId,
    geoMentionChecks.engine,
    desc(geoMentionChecks.capturedAt),
  ] as const;

  if (isD1(db)) {
    // DISTINCT ON + ILIKE are pg-only. The dedupe and the engine/mentioned/
    // substring filters + paging all run in JS over the group-contiguous rows.
    const rows = await db
      .select(summaryColumns)
      .from(geoMentionChecks)
      .$withCache(GEO_CHECK_AGGREGATE_CACHE)
      .where(summaryWhere)
      .orderBy(...summaryOrder);
    let deduped = takeFirstPerGroup(
      rows,
      (row) => `${row.promptId}${row.engine}`
    );
    if (query?.engine) {
      deduped = deduped.filter((row) => row.engine === query.engine);
    }
    if (query?.mentioned !== undefined) {
      deduped = deduped.filter((row) => row.mentioned === query.mentioned);
    }
    if (query?.query) {
      const needle = query.query.toLowerCase();
      deduped = deduped.filter((row) =>
        row.prompt.toLowerCase().includes(needle)
      );
    }
    deduped = deduped.sort(
      (left, right) =>
        (right.lastCheckedAt?.getTime() ?? 0) -
          (left.lastCheckedAt?.getTime() ?? 0) ||
        left.promptId.localeCompare(right.promptId) ||
        left.engine.localeCompare(right.engine)
    );
    return query
      ? deduped.slice(query.offset, query.offset + query.limit + 1)
      : deduped;
  }

  const latest = db
    .selectDistinctOn(
      [geoMentionChecks.promptId, geoMentionChecks.engine],
      summaryColumns
    )
    .from(geoMentionChecks)
    .where(summaryWhere)
    .orderBy(...summaryOrder)
    .as("latest_geo_prompt_summaries");

  const rows = db
    .select()
    .from(latest)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(
      and(
        query?.engine ? eq(latest.engine, query.engine) : undefined,
        query?.mentioned === undefined
          ? undefined
          : eq(latest.mentioned, query.mentioned),
        query?.query
          ? ilike(latest.prompt, `%${query.query.replace(/[\\%_]/g, "\\$&")}%`)
          : undefined
      )
    )
    .orderBy(desc(latest.lastCheckedAt), latest.promptId, latest.engine);
  return query
    ? await rows.limit(query.limit + 1).offset(query.offset)
    : await rows;
}

export async function queryGeoCheckPromptHistory(
  scope: GeoCheckScope,
  query: GeoCheckPromptHistoryQuery
): Promise<GeoCheckPromptHistoryRow[]> {
  if (query.promptIds.length === 0) {
    return [];
  }

  // Mention state only: the answer, excerpt, grounding and sources of an older
  // check are loaded on demand through `queryGeoCheckById`.
  const rowsQuery = db
    .select({
      id: geoMentionChecks.id,
      scanId: geoMentionChecks.scanId,
      engine: geoMentionChecks.engine,
      mentioned: geoMentionChecks.mentioned,
      ownedSourceCited: geoMentionChecks.ownedSourceCited,
      position: geoMentionChecks.position,
      sentiment: geoMentionChecks.sentiment,
      competitors: geoMentionChecks.competitors,
      language: geoMentionChecks.language,
      capturedAt: geoMentionChecks.capturedAt,
    })
    .from(geoMentionChecks)
    .where(
      and(
        mentionFilters(scope, undefined, {
          sequences: "single",
          englishOnly: !query.scanId,
        }),
        inArray(geoMentionChecks.promptId, query.promptIds),
        query.scanId ? eq(geoMentionChecks.scanId, query.scanId) : undefined,
        eq(geoMentionChecks.turn, 0)
      )
    )
    .orderBy(desc(geoMentionChecks.capturedAt));
  return await (query.scanId ? rowsQuery : rowsQuery.limit(query.limit));
}

export async function queryGeoCheckCompetitorShare(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  limit: number,
  options?: GeoCheckFilterOptions
): Promise<GeoCheckCompetitorShareRow[]> {
  const brand = competitorBrand();
  // unnest lateral = a plain cross join over json_each on SQLite (json_each
  // already sees columns from the left table, no LATERAL keyword needed).
  const joined = isD1(db)
    ? db
        .select({ brand, mentions: countInt(sql`count(*)`) })
        .from(geoMentionChecks)
        .crossJoin(sql`json_each(${geoMentionChecks.competitors}) as brand`)
    : db
        .select({ brand, mentions: countInt(sql`count(*)`) })
        .from(geoMentionChecks)
        .crossJoinLateral(unnestedCompetitorBrand);
  const rows = await joined
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(mentionFilters(scope, window, options))
    .groupBy(brand)
    .orderBy(sql`count(*) desc`)
    .limit(limit);

  return rows.map((row) => ({
    brand: row.brand,
    mentions: toNumber(row.mentions),
  }));
}

export async function queryGeoCheckCompetitorShareTimeseries(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckCompetitorShareTimeseriesRow[]> {
  const day = dayExpr();
  const brand = competitorBrand();
  const joined = isD1(db)
    ? db
        .select({ brand, day, mentions: countInt(sql`count(*)`) })
        .from(geoMentionChecks)
        .crossJoin(sql`json_each(${geoMentionChecks.competitors}) as brand`)
    : db
        .select({ brand, day, mentions: countInt(sql`count(*)`) })
        .from(geoMentionChecks)
        .crossJoinLateral(unnestedCompetitorBrand);
  const rows = await joined
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(mentionFilters(scope, window))
    .groupBy(brand, day)
    .orderBy(day);

  return rows.map((row) => ({
    brand: row.brand,
    day: toDay(row.day),
    mentions: toNumber(row.mentions),
  }));
}

export async function queryGeoCheckCompetitorShareTrends(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined,
  limit: number
): Promise<GeoCheckCompetitorShareTrendRow[]> {
  // ponytail: db.execute has no $withCache; nested subqueries drop join aliases
  const withinParts = capturedWithin(window);
  const projectFilter = scope.projectId
    ? sql`and ${geoMentionChecks.projectId} = ${scope.projectId}`
    : sql``;
  const windowFilter =
    withinParts.length > 0 ? sql`and ${and(...withinParts)}` : sql``;

  // drizzle's D1 client has no .execute(); .all() returns the row list.
  const result = await (isD1(db)
    ? (
        db as unknown as {
          all(q: SQL): Promise<{ day: string; brand: string; share: number }[]>;
        }
      )
        .all(sql`
    with daily_mentions as (
      select
        strftime('%Y-%m-%d', ${geoMentionChecks.capturedAt} / 1000, 'unixepoch') as day,
        brand.value as brand,
        count(*) as mentions
      from ${geoMentionChecks}
      cross join json_each(${geoMentionChecks.competitors}) as brand
      where ${geoMentionChecks.organizationId} = ${scope.organizationId}
        ${projectFilter}
        ${windowFilter}
        ${withoutPersonaRowsSql}
      group by day, brand.value
    ), brands as (
      select brand
      from daily_mentions
      group by brand
      order by sum(mentions) desc
      limit ${limit}
    ), selected_mentions as (
      select daily_mentions.*
      from daily_mentions
      inner join brands on brands.brand = daily_mentions.brand
    ), daily_totals as (
      select day, sum(mentions) as mentions
      from selected_mentions
      group by day
    )
    select
      daily_totals.day,
      brands.brand,
      round(coalesce(selected_mentions.mentions, 0) * 1.0 / nullif(daily_totals.mentions, 0), 3) as share
    from daily_totals
    cross join brands
    left join selected_mentions
      on selected_mentions.day = daily_totals.day
      and selected_mentions.brand = brands.brand
    order by daily_totals.day asc, brands.brand asc
  `)
        .then((rows) => ({ rows }))
    : db.execute<{
        day: string;
        brand: string;
        share: number;
      }>(sql`
    with daily_mentions as (
      select
        (${geoMentionChecks.capturedAt})::date as day,
        brand,
        count(*)::int as mentions
      from ${geoMentionChecks}
      cross join lateral unnest(${geoMentionChecks.competitors}) as brand
      where ${geoMentionChecks.organizationId} = ${scope.organizationId}
        ${projectFilter}
        ${windowFilter}
        ${withoutPersonaRowsSql}
      group by day, brand
    ), brands as (
      select brand
      from daily_mentions
      group by brand
      order by sum(mentions) desc
      limit ${limit}
    ), selected_mentions as (
      select daily_mentions.*
      from daily_mentions
      inner join brands on brands.brand = daily_mentions.brand
    ), daily_totals as (
      select day, sum(mentions)::int as mentions
      from selected_mentions
      group by day
    )
    select
      daily_totals.day,
      brands.brand,
      round(coalesce(selected_mentions.mentions, 0)::numeric / nullif(daily_totals.mentions, 0), 3)::float8 as share
    from daily_totals
    cross join brands
    left join selected_mentions
      on selected_mentions.day = daily_totals.day
      and selected_mentions.brand = brands.brand
    order by daily_totals.day asc, brands.brand asc
  `));

  return (result.rows as { day: string; brand: string; share: number }[]).map(
    (row) => ({
      day: toDay(row.day),
      brand: row.brand,
      share: toNumber(row.share),
    })
  );
}

export async function queryGeoCheckCompetitorTimeseries(
  scope: GeoCheckScope,
  brand: string,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckCompetitorTimeseriesRow[]> {
  const filters = [
    scopeWhere(scope),
    withoutPersonaRows,
    ...capturedWithin(window),
  ];

  const day = dayExpr();
  const rows = await db
    .select({
      day,
      mentions: countInt(
        sql`count(*) filter (where ${hasCompetitorBrand(brand)})`
      ),
      checks: countInt(sql`count(*)`),
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(and(...filters))
    .groupBy(day)
    .orderBy(day);

  return rows.map((row) => ({
    day: toDay(row.day),
    mentions: toNumber(row.mentions),
    checks: toNumber(row.checks),
  }));
}

export async function queryGeoCheckCompetitorPrompts(
  scope: GeoCheckScope,
  brand: string,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckCompetitorPromptRow[]> {
  const filters = [
    scopeWhere(scope),
    withoutPersonaRows,
    hasCompetitorBrand(brand),
    ...capturedWithin(window),
  ];

  const competitorPromptColumns = {
    promptId: geoMentionChecks.promptId,
    engine: geoMentionChecks.engine,
    prompt: geoMentionChecks.prompt,
    mentioned: geoMentionChecks.mentioned,
    position: geoMentionChecks.position,
    capturedAt: geoMentionChecks.capturedAt,
  };
  const competitorPromptOrder = [
    geoMentionChecks.promptId,
    geoMentionChecks.engine,
    desc(geoMentionChecks.capturedAt),
  ] as const;
  const rows = isD1(db)
    ? takeFirstPerGroup(
        await db
          .select(competitorPromptColumns)
          .from(geoMentionChecks)
          .$withCache(GEO_CHECK_AGGREGATE_CACHE)
          .where(and(...filters))
          .orderBy(...competitorPromptOrder),
        (row) => `${row.promptId}${row.engine}`
      )
    : await db
        .selectDistinctOn(
          [geoMentionChecks.promptId, geoMentionChecks.engine],
          competitorPromptColumns
        )
        .from(geoMentionChecks)
        .$withCache(GEO_CHECK_AGGREGATE_CACHE)
        .where(and(...filters))
        .orderBy(...competitorPromptOrder);

  return rows
    .map((row) => ({
      promptId: row.promptId,
      engine: row.engine,
      prompt: row.prompt,
      mentioned: row.mentioned,
      position: row.position,
      capturedAt: row.capturedAt,
    }))
    .sort(
      (left, right) => right.capturedAt.getTime() - left.capturedAt.getTime()
    );
}

export async function queryGeoCheckCompetitorPromptSummary(
  scope: GeoCheckScope,
  brand: string,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckCompetitorPromptSummaryRow> {
  const summaryWhere = and(
    scopeWhere(scope),
    withoutPersonaRows,
    hasCompetitorBrand(brand),
    ...capturedWithin(window)
  );
  const summaryOrder = [
    geoMentionChecks.promptId,
    geoMentionChecks.engine,
    desc(geoMentionChecks.capturedAt),
  ] as const;

  if (isD1(db)) {
    // DISTINCT ON + array_agg are pg-only; dedupe + aggregate in JS.
    const rows = takeFirstPerGroup(
      await db
        .select({
          promptId: geoMentionChecks.promptId,
          engine: geoMentionChecks.engine,
          mentioned: geoMentionChecks.mentioned,
        })
        .from(geoMentionChecks)
        .$withCache(GEO_CHECK_AGGREGATE_CACHE)
        .where(summaryWhere)
        .orderBy(...summaryOrder),
      (row) => `${row.promptId}${row.engine}`
    );
    return {
      answers: rows.length,
      prompts: new Set(rows.map((row) => row.promptId)).size,
      engineIds: [...new Set(rows.map((row) => row.engine))],
      ownMentioned: rows.filter((row) => row.mentioned).length,
    };
  }

  const latest = db
    .selectDistinctOn([geoMentionChecks.promptId, geoMentionChecks.engine], {
      promptId: geoMentionChecks.promptId,
      engine: geoMentionChecks.engine,
      mentioned: geoMentionChecks.mentioned,
    })
    .from(geoMentionChecks)
    .where(summaryWhere)
    .orderBy(...summaryOrder)
    .as("latest_geo_competitor_prompts");

  const [row] = await db
    .select({
      answers: sql<number>`count(*)::int`,
      prompts: sql<number>`count(distinct ${latest.promptId})::int`,
      engineIds: sql<
        string[]
      >`coalesce(array_agg(distinct ${latest.engine}), '{}')`,
      ownMentioned: sql<number>`count(*) filter (where ${latest.mentioned})::int`,
    })
    .from(latest)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE);

  return {
    answers: toNumber(row?.answers),
    prompts: toNumber(row?.prompts),
    engineIds: row?.engineIds ?? [],
    ownMentioned: toNumber(row?.ownMentioned),
  };
}

export async function queryGeoCheckLanguageShare(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckLanguageShareRow[]> {
  const filters = [
    scopeWhere(scope),
    withoutPersonaRows,
    ...capturedWithin(window),
  ];

  const language = sql<string>`case when ${geoMentionChecks.language} = '' then 'English' else ${geoMentionChecks.language} end`;
  const visible = sql`${geoMentionChecks.mentioned} or ${geoMentionChecks.ownedSourceCited}`;
  const rows = await db
    .select({
      language,
      checks: countInt(sql`count(*)`),
      mentions: countInt(
        sql`count(*) filter (where ${geoMentionChecks.mentioned})`
      ),
      mentionRate: rateExpr(sql`${geoMentionChecks.mentioned}`),
      citations: countInt(
        sql`count(*) filter (where ${geoMentionChecks.ownedSourceCited})`
      ),
      visibility: countInt(sql`count(*) filter (where ${visible})`),
      visibilityRate: rateExpr(visible),
      avgPosition: avgPositionExpr(),
      lastCheckedAt: sql<Date>`max(${geoMentionChecks.capturedAt})`,
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(and(...filters))
    .groupBy(language)
    .orderBy(
      isD1(db)
        ? sql`count(*) filter (where ${visible}) * 1.0 / nullif(count(*), 0) desc`
        : sql`count(*) filter (where ${visible})::numeric / nullif(count(*), 0) desc`
    );

  return rows.map((row) => ({
    language: row.language,
    checks: toNumber(row.checks),
    mentions: toNumber(row.mentions),
    mentionRate: toNumber(row.mentionRate),
    citations: toNumber(row.citations),
    visibility: toNumber(row.visibility),
    visibilityRate: toNumber(row.visibilityRate),
    avgPosition: toNullableNumber(row.avgPosition),
    lastCheckedAt: toDate(row.lastCheckedAt),
  }));
}

export async function queryGeoCheckLanguageShareTrends(
  scope: GeoCheckScope,
  window: GeoCheckWindow | undefined
): Promise<GeoCheckLanguageShareTrendRow[]> {
  const filters = [
    scopeWhere(scope),
    withoutPersonaRows,
    ...capturedWithin(window),
  ];
  const language = sql<string>`case when ${geoMentionChecks.language} = '' then 'English' else ${geoMentionChecks.language} end`;
  const day = dayExpr();

  const rows = await db
    .select({
      day,
      language,
      mentionRate: rateExpr(sql`${geoMentionChecks.mentioned}`),
      visibilityRate: rateExpr(
        sql`${geoMentionChecks.mentioned} or ${geoMentionChecks.ownedSourceCited}`
      ),
    })
    .from(geoMentionChecks)
    .$withCache(GEO_CHECK_AGGREGATE_CACHE)
    .where(and(...filters))
    .groupBy(day, language)
    .orderBy(day, language);

  return rows.map((row) => ({
    day: toDay(row.day),
    language: row.language,
    mentionRate: toNumber(row.mentionRate),
    visibilityRate: toNumber(row.visibilityRate),
  }));
}

export async function queryGeoCheckSequenceResults(
  scope: GeoCheckScope,
  sequenceId: string | undefined
): Promise<GeoCheckSequenceResultRow[]> {
  const filters = [
    scopeWhere(scope),
    sql`${geoMentionChecks.sequenceId} is not null`,
  ];
  if (sequenceId) {
    filters.push(eq(geoMentionChecks.sequenceId, sequenceId));
  }

  const sequenceColumns = {
    sequenceId: geoMentionChecks.sequenceId,
    turn: geoMentionChecks.turn,
    engine: geoMentionChecks.engine,
    prompt: geoMentionChecks.prompt,
    answer: geoMentionChecks.answer,
    mentioned: geoMentionChecks.mentioned,
    ownedSourceCited: geoMentionChecks.ownedSourceCited,
    position: geoMentionChecks.position,
    sentiment: geoMentionChecks.sentiment,
    excerpt: geoMentionChecks.excerpt,
    sources: geoMentionChecks.sources,
    grounding: geoMentionChecks.grounding,
    finishReason: geoMentionChecks.finishReason,
    promptTokens: geoMentionChecks.promptTokens,
    outputTokens: geoMentionChecks.outputTokens,
    reasoningTokens: geoMentionChecks.reasoningTokens,
    lastCheckedAt: geoMentionChecks.capturedAt,
  };
  const sequenceOrder = [
    geoMentionChecks.sequenceId,
    geoMentionChecks.turn,
    geoMentionChecks.engine,
    desc(geoMentionChecks.capturedAt),
  ] as const;
  const rows = isD1(db)
    ? takeFirstPerGroup(
        await db
          .select(sequenceColumns)
          .from(geoMentionChecks)
          .where(and(...filters))
          .orderBy(...sequenceOrder),
        (row) => `${row.sequenceId}${row.turn}${row.engine}`
      )
    : await db
        .selectDistinctOn(
          [
            geoMentionChecks.sequenceId,
            geoMentionChecks.turn,
            geoMentionChecks.engine,
          ],
          sequenceColumns
        )
        .from(geoMentionChecks)
        .where(and(...filters))
        .orderBy(...sequenceOrder);

  return rows.flatMap((row) => {
    if (!row.sequenceId) {
      return [];
    }
    return [
      {
        sequenceId: row.sequenceId,
        turn: row.turn,
        engine: row.engine,
        prompt: row.prompt,
        answer: row.answer,
        mentioned: row.mentioned,
        ownedSourceCited: row.ownedSourceCited,
        position: row.position,
        sentiment: row.sentiment,
        excerpt: row.excerpt,
        sources: row.sources,
        grounding: parseGeoCheckGrounding(row.grounding),
        finishReason: row.finishReason,
        promptTokens: row.promptTokens,
        outputTokens: row.outputTokens,
        reasoningTokens: row.reasoningTokens,
        truncated:
          row.finishReason === null ? null : row.finishReason === "length",
        lastCheckedAt: row.lastCheckedAt,
      },
    ];
  });
}

const SCAN_COMPARISON_SCAN_COUNT = 2;

export async function queryGeoScanComparison(
  input: GeoCheckScanComparisonInput
): Promise<GeoCheckScanComparison> {
  // Daily recaps compare closing snapshots, not the last two intraday scans.
  // Keep the dashboard's unbounded, start-ordered comparison unchanged.
  const cutoffs = input.window
    ? [input.window.toExclusive, input.window.from]
    : [undefined];
  const scanGroups = await Promise.all(
    cutoffs.map((cutoff) =>
      db
        .select({
          id: geoScans.id,
          startedAt: geoScans.startedAt,
          finishedAt: geoScans.finishedAt,
        })
        .from(geoScans)
        .where(
          and(
            eq(geoScans.projectId, input.projectId),
            eq(geoScans.status, "completed"),
            cutoff ? lt(geoScans.finishedAt, cutoff) : undefined
          )
        )
        .orderBy(
          ...(cutoff
            ? [desc(geoScans.finishedAt), desc(geoScans.id)]
            : [desc(geoScans.startedAt)])
        )
        .limit(cutoff ? 1 : SCAN_COMPARISON_SCAN_COUNT)
    )
  );

  const currentScan = scanGroups[0]?.[0] ?? null;
  const previousScan =
    (input.window ? scanGroups[1]?.[0] : scanGroups[0]?.[1]) ?? null;
  if (!currentScan || !previousScan) {
    return { previousScan: null, currentScan, previous: [], current: [] };
  }

  const rows = await db
    .select({
      scanId: geoMentionChecks.scanId,
      engine: geoMentionChecks.engine,
      promptId: geoMentionChecks.promptId,
      prompt: geoMentionChecks.prompt,
      mentioned: geoMentionChecks.mentioned,
      ownedSourceCited: geoMentionChecks.ownedSourceCited,
      position: geoMentionChecks.position,
      competitors: geoMentionChecks.competitors,
      // The diff only reads source domains. Search queries and titles make up
      // most of the column, so only url + domain of each source leave the
      // database (url is still needed: the parser drops sources without a
      // valid URL). jsonb_* = json_object/group_array/each on SQLite, where
      // the element is source.value.
      grounding: isD1(db)
        ? sql<unknown>`json_object('sources', coalesce((
            select json_group_array(
              json_object('url', source.value ->> 'url', 'domain', source.value ->> 'domain')
            )
            from json_each(
              case
                when json_type(${geoMentionChecks.grounding}->'sources') = 'array'
                then ${geoMentionChecks.grounding}->'sources'
                else '[]'
              end
            ) as source
          ), '[]'))`
        : sql<unknown>`jsonb_build_object('sources', (
        select coalesce(
          jsonb_agg(jsonb_build_object('url', source->'url', 'domain', source->'domain')),
          '[]'::jsonb
        )
        from jsonb_array_elements(
          case
            when jsonb_typeof(${geoMentionChecks.grounding}->'sources') = 'array'
            then ${geoMentionChecks.grounding}->'sources'
            else '[]'::jsonb
          end
        ) as source
      ))`,
      capturedAt: geoMentionChecks.capturedAt,
    })
    .from(geoMentionChecks)
    .where(
      and(
        eq(geoMentionChecks.projectId, input.projectId),
        inArray(geoMentionChecks.scanId, [currentScan.id, previousScan.id]),
        eq(geoMentionChecks.turn, 0),
        isNull(geoMentionChecks.sequenceId),
        inArray(geoMentionChecks.language, [...GEO_CHECK_ENGLISH_LANGUAGES])
      )
    );

  const previous: GeoCheckScanComparisonRow[] = [];
  const current: GeoCheckScanComparisonRow[] = [];
  for (const row of rows) {
    const mapped: GeoCheckScanComparisonRow = {
      scanId: row.scanId,
      engine: row.engine,
      promptId: row.promptId,
      prompt: row.prompt,
      mentioned: row.mentioned,
      ownedSourceCited: row.ownedSourceCited,
      position: row.position,
      competitors: row.competitors,
      // json_object returns text on D1 (the sql<> fragment bypasses the
      // json column mapper); pg hands back a parsed jsonb value.
      grounding: parseGeoCheckGrounding(
        typeof row.grounding === "string"
          ? JSON.parse(row.grounding)
          : row.grounding
      ),
      capturedAt: row.capturedAt,
    };
    if (row.scanId === currentScan.id) {
      current.push(mapped);
    }
    if (row.scanId === previousScan.id) {
      previous.push(mapped);
    }
  }

  return { previousScan, currentScan, previous, current };
}
