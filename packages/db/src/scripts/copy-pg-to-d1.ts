/**
 * Copy Postgres -> D1.
 *
 * Reads every row from each pg table (via the pg drizzle schema), transforms
 * values to their SQLite form, and inserts into the D1 binding / local sqlite
 * in FK-safe order. Per-table verification compares row counts and a content
 * checksum so a dry run can prove fidelity before cutover.
 *
 * Usage:
 *   SOURCE=postgres://... bun run src/scripts/copy-pg-to-d1.ts [--dry-run]
 *
 * The transform rules mirror gen-sqlite-schema.ts:
 *   jsonb  -> JSON text         (already objects; JSON.stringify)
 *   text[] -> JSON text array
 *   timestamptz/date -> ms epoch integer
 *   boolean -> 0/1
 *   pgEnum -> text literal (no change)
 */

export type CopyReport = {
  table: string;
  rows: number;
  checksum: string;
  inserted: number;
  ok: boolean;
  error?: string;
};

// Tables in dependency order (parents before children). Generated from the
// FK graph; keep in sync with schema.ts. Tables with no incoming FK can go
// first; self-referencing tables are deferred (FK off during load).
export const COPY_ORDER: string[] = [
  "users",
  "organizations",
  "projects",
  "members",
  "brand_settings",
  "brand_references",
  "brand_guidelines",
  "brand_guideline_colors",
  "brand_guideline_fonts",
  "brand_guideline_tokens",
  "brand_guideline_assets",
  "brand_guideline_screenshots",
  "brand_sitemaps",
  "brand_sitemap_pages",
  "posts",
  "post_collections",
  "content_publications",
  "chat_sessions",
  "chat_attachments",
  "skills",
  "onboarding_suggestions",
  "organization_notification_settings",
  "user_backup_codes",
  "social_connections",
  "tracked_social_accounts",
  "social_experiments",
  "github_app_installations",
  "github_integrations",
  "linear_integrations",
  "slack_integrations",
  "granola_integrations",
  "mcp_server_integrations",
  "mcp_oauth_credentials",
  "mcp_oauth_pending_authorizations",
  "mcp_tool_index",
  "mcp_session_tool_activations",
  "agent_sessions",
  "agent_feedback",
  "content_triggers",
  "content_trigger_lookback_windows",
  "repository_outputs",
  "geo_settings",
  "geo_prompts",
  "geo_prompt_sequences",
  "geo_personas",
  "geo_persona_memories",
  "geo_competitors",
  "geo_shelf_sources",
  "geo_scans",
  "geo_mention_checks",
  "geo_scan_events",
  "geo_agent_readiness_reports",
  "geo_prompt_suggestions",
  "geo_content_briefs",
  "geo_prospect_reports",
  "google_search_console_integrations",
  "connected_social_accounts",
  "discussion_comments",
  "discussion_reactions",
  "autonomy_mandates",
  "autonomy_signals",
  "autonomy_goals",
  "autonomy_runs",
  "autonomy_tasks",
  "autonomy_actions",
  "autonomy_checkpoints",
  "autonomy_outbox",
  "autonomy_claims",
  "autonomy_controller_leases",
];

/** Transform one pg value to its SQLite storage form. */
export function toSqlite(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (Array.isArray(value) || (typeof value === "object" && value !== null)) {
    return JSON.stringify(value);
  }
  if (typeof value === "bigint") {
    return Number(value);
  }
  return value;
}

/**
 * Transform one value coming from `row_to_json` (JSONL export) using the
 * column's pg `data_type`. `toSqlite` keys off JS runtime types, which works
 * when the source is a live pg driver; the JSONL path needs the declared type
 * because timestamps arrive as ISO strings and could be mistaken for text.
 * Result shapes are identical to `toSqlite` output so `checksum` and the D1
 * read-back compare apples to apples.
 */
export function toSqliteTyped(value: unknown, pgType: string): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  switch (pgType) {
    case "timestamp without time zone":
    case "timestamp with time zone":
    case "date": {
      const s = String(value).trim();
      // row_to_json emits naive timestamps without an offset; node-postgres
      // parses them as UTC, so do the same to get identical epoch-ms.
      if (!/T|\s/.test(s)) {
        return Date.parse(`${s}T00:00:00Z`);
      }
      const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
      return Date.parse(hasZone ? s : `${s}Z`);
    }
    case "boolean":
      return value === true || value === "t" || value === "true" ? 1 : 0;
    case "json":
    case "jsonb":
    case "ARRAY":
      return JSON.stringify(value);
    default:
      return value;
  }
}

/** Render a transformed value as a SQL literal for INSERT statements. */
export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("non-finite number cannot be a SQL literal");
    }
    return String(value);
  }
  return `'${String(value).replaceAll("'", "''")}'`;
}

/** Order-independent content checksum over rows (hex of a simple hash). */
export function checksum(rows: Record<string, unknown>[]): string {
  let h = 5381n;
  const mask = 0xffff_ffff_ffff_ffffn;
  const sorted = rows
    .map((r) => JSON.stringify(r, Object.keys(r).sort()))
    .sort();
  for (const s of sorted) {
    for (let i = 0; i < s.length; i++) {
      // djbx33a over chars; mask each step so the BigInt stays 64-bit
      // (unbounded growth OOMs on tables beyond a few thousand rows).
      h = ((h * 33n) ^ BigInt(s.charCodeAt(i))) & mask;
    }
  }
  return h.toString(16);
}

/**
 * Copy one table. `dest` is a minimal sqlite-write interface (bun:sqlite or a
 * D1 batch wrapper) — kept injectable so the same code serves a local dry run
 * and a real D1 import.
 */
/** Minimal pg client surface this script needs (pg has no bundled types). */
export interface PgSource {
  query(text: string): Promise<{ rows: Record<string, unknown>[] }>;
}

export async function copyTable(
  pool: PgSource,
  table: string,
  insert: (table: string, rows: Record<string, unknown>[]) => Promise<number>,
  batchSize = 500
): Promise<CopyReport> {
  try {
    const res = await pool.query(`SELECT * FROM "${table}"`);
    const rows = res.rows as Record<string, unknown>[];
    const transformed = rows.map((r) => {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(r)) {
        out[k] = toSqlite(r[k]);
      }
      return out;
    });
    let inserted = 0;
    for (let i = 0; i < transformed.length; i += batchSize) {
      inserted += await insert(table, transformed.slice(i, i + batchSize));
    }
    return {
      table,
      rows: rows.length,
      inserted,
      checksum: checksum(transformed),
      ok: inserted === rows.length,
    };
  } catch (e) {
    return {
      table,
      rows: 0,
      inserted: 0,
      checksum: "",
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
