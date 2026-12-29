import { isD1 } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import { geoScans } from "@notra/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { GeoScanProjectContext, GeoScanPlannedTask } from "../types/geo";
import { geoScanAnswerKey } from "../utils/geo-scan-plan";
import { geoDb, geoSkip } from "./effect";

// SQL fragments are extracted so tests can compile them with both dialects.
// jsonb_array_elements = json_each; ->> takes a raw label on both dialects;
// ANY(keys[]) becomes an IN over json_each of a JSON-text param on D1.
export function omitScanTasksPlanSet(d1: boolean, keys: string[]) {
  const retained = d1
    ? sql`(select coalesce(json_group_array(json(task.value)), '[]') from json_each(coalesce(${geoScans.plan}->'tasks', '[]')) task where json_extract(task.value, '$.key') not in (select value from json_each(${sql.param(JSON.stringify(keys))})))`
    : sql`(select coalesce(jsonb_agg(task), '[]'::jsonb) from jsonb_array_elements(coalesce(${geoScans.plan}->'tasks', '[]'::jsonb)) task where not ((task->>'key') = any(${sql.param(keys)}::text[])))`;
  // json() keeps the aggregated text stored as an array, not a string.
  return d1
    ? sql`json_set(json_set(${geoScans.plan}, '$.tasks', json(${retained})), '$.totalChecks', (select coalesce(json_array_length(${retained}), 0)))`
    : sql`jsonb_set(jsonb_set(${geoScans.plan}, '{tasks}', ${retained}), '{totalChecks}', to_jsonb(jsonb_array_length(${retained})))`;
}

// ->> takes a raw label on both dialects, so the old-status fragment is
// shared. IS / IS NOT is the SQLite null-safe equality for (not) distinct
// from. jsonb_set + || + jsonb_build_object = json_set + json_patch +
// json_object; json() embeds the merged object as JSON, not a string.
export function taskStatusSets(
  d1: boolean,
  key: string,
  engine: string,
  status: string
) {
  // SQLite's ->> label lookup fails on keys containing quotes, and answer keys
  // are JSON strings like ["p","e","l"]. json_each exposes the raw member name
  // in `key`, which matches any content.
  const oldStatus = d1
    ? sql`(select value from json_each(${geoScans.plan}->'taskStates') where key = ${key})`
    : sql`${geoScans.plan}->'taskStates'->>${key}`;
  return {
    plan: d1
      ? sql`json_set(${geoScans.plan}, '$.taskStates', json(json_patch(coalesce(${geoScans.plan}->'taskStates', '{}'), json_object(${key}, ${status}))))`
      : sql`jsonb_set(${geoScans.plan}, '{taskStates}', coalesce(${geoScans.plan}->'taskStates', '{}'::jsonb) || jsonb_build_object(${key}::text, ${status}::text))`,
    planSummary: d1
      ? sql`
        case
          when ${geoScans.planSummary} is null then null
          when ${oldStatus} is ${status}
            then ${geoScans.planSummary}
          else json_set(
            ${geoScans.planSummary},
            '$.taskCounts',
            json(coalesce((
              select json_group_array(json(recounts.item)) from (
                select
                  case
                    when counts.value->>'engine' = ${engine} then
                      json_set(
                        counts.value,
                        '$.failedChecks',
                        max(
                          0,
                          coalesce(cast(counts.value->>'failedChecks' as integer), 0) +
                            case
                              when ${oldStatus} = 'failed'
                                and ${status} <> 'failed' then -1
                              when ${oldStatus} is not 'failed'
                                and ${status} = 'failed' then 1
                              else 0
                            end
                        )
                      )
                    else counts.value
                  end as item
                from json_each(
                  coalesce(${geoScans.planSummary}->'taskCounts', '[]')
                ) counts
                order by counts.key
              ) recounts
            ), '[]')))
          end
      `
      : sql`
        case
          when ${geoScans.planSummary} is null then null
          when ${geoScans.plan}->'taskStates'->>${key} is not distinct from ${status}::text
            then ${geoScans.planSummary}
          else jsonb_set(
            ${geoScans.planSummary},
            '{taskCounts}',
            coalesce((
              select jsonb_agg(
                case
                  when counts.item->>'engine' = ${engine}::text then
                    jsonb_set(
                      counts.item,
                      '{failedChecks}',
                      to_jsonb(greatest(
                        0,
                        coalesce((counts.item->>'failedChecks')::integer, 0) +
                          case
                            when ${geoScans.plan}->'taskStates'->>${key} = 'failed'
                              and ${status}::text <> 'failed' then -1
                            when ${geoScans.plan}->'taskStates'->>${key} is distinct from 'failed'
                              and ${status}::text = 'failed' then 1
                            else 0
                          end
                      ))
                    )
                  else counts.item
                end
                order by counts.ordinality
              )
              from jsonb_array_elements(
                coalesce(${geoScans.planSummary}->'taskCounts', '[]'::jsonb)
              ) with ordinality as counts(item, ordinality)
            ), '[]'::jsonb)
          )
        end
      `,
  };
}

/** Natural conversation endings remove unneeded future turns from the plan atomically. */
export const omitGeoScanTasks = Effect.fn("geo.omitScanTasks")(function* (
  context: Pick<
    GeoScanProjectContext,
    "organizationId" | "projectId" | "scanId"
  >,
  keys: string[]
) {
  if (keys.length === 0) {
    return;
  }
  yield* geoDb("scan plan update failed", () =>
    db
      .update(geoScans)
      .set({
        plan: omitScanTasksPlanSet(isD1(db), keys),
      })
      .where(
        and(
          eq(geoScans.id, context.scanId),
          eq(geoScans.projectId, context.projectId),
          eq(geoScans.organizationId, context.organizationId),
          eq(geoScans.status, "running")
        )
      )
  );
});

export const updateGeoScanTaskStatus = Effect.fn("geo.updateScanTaskStatus")(
  function* (
    context: Pick<
      GeoScanProjectContext,
      "organizationId" | "projectId" | "scanId"
    >,
    task: Pick<GeoScanPlannedTask, "prompt" | "engine" | "language">,
    status: "running" | "failed",
    turn = 0
  ) {
    const key = geoScanAnswerKey(
      task.prompt.id,
      task.engine,
      task.language,
      turn
    );
    yield* geoDb("scan task status update failed", () =>
      db
        .update(geoScans)
        .set(taskStatusSets(isD1(db), key, task.engine, status))
        .where(
          and(
            eq(geoScans.id, context.scanId),
            eq(geoScans.organizationId, context.organizationId),
            eq(geoScans.projectId, context.projectId),
            eq(geoScans.status, "running")
          )
        )
    ).pipe(
      geoSkip("scan task status update failed", {
        organizationId: context.organizationId,
        projectId: context.projectId,
        scanId: context.scanId,
        promptId: task.prompt.id,
        engine: task.engine,
        language: task.language,
      })
    );
  }
);
