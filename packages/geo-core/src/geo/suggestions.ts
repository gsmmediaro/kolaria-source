import { runTx, withSerialized } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import { geoPrompts, geoPromptSuggestions } from "@notra/db/schema";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import { GeoSuggestionNotFoundError } from "../schemas/suggestion-errors";
import type { DbTransaction } from "../types/db";
import type { GeoScopeInput } from "../types/geo";
import type {
  GeoSuggestionInput,
  GeoSuggestionRow,
} from "../types/suggestions";
import { geoDb } from "./effect";
import { GeoDatabaseError } from "./errors";
import { toTrackedPrompt } from "./mappers";
import { requireGeoProject } from "./projects";
import { promptKey } from "./prompt-key";

export const listSuggestions = Effect.fn("geo.suggestions.list")(function* (
  input: GeoScopeInput
) {
  const scope = yield* requireGeoProject(input);
  const rows = yield* geoDb("list suggestions", () =>
    db.query.geoPromptSuggestions.findMany({
      where: and(
        eq(geoPromptSuggestions.organizationId, input.organizationId),
        eq(geoPromptSuggestions.projectId, scope.projectId),
        eq(geoPromptSuggestions.status, "pending")
      ),
      orderBy: [desc(geoPromptSuggestions.createdAt)],
    })
  );
  return {
    suggestions: rows.map((row) => ({
      id: row.id,
      prompt: row.prompt,
      title: row.title,
      source: row.source,
      keywords: row.sourceKeywords,
      createdAt: row.createdAt.toISOString(),
    })),
  };
});

/** SQL-only transaction adapter. Project lock serializes normalized prompt reuse. */
async function acceptSuggestionInTx(
  tx: DbTransaction,
  organizationId: string,
  projectId: string,
  suggestion: GeoSuggestionRow
) {
  const existing = await tx.query.geoPrompts.findFirst({
    where: and(
      eq(geoPrompts.organizationId, organizationId),
      eq(geoPrompts.projectId, projectId),
      sql`lower(trim(${geoPrompts.prompt})) = ${promptKey(suggestion.prompt)}`
    ),
  });
  // The prompt id is generated up front so the optional insert and the
  // suggestion update can commit as one batch on D1.
  const promptId = existing?.id ?? crypto.randomUUID();
  await runTx(tx, async (w) => {
    if (!existing) {
      await w.insert(geoPrompts).values({
        id: promptId,
        organizationId,
        projectId,
        prompt: suggestion.prompt,
        title: suggestion.title,
      });
    }
    await w
      .update(geoPromptSuggestions)
      .set({ status: "accepted", acceptedPromptId: promptId })
      .where(
        and(
          eq(geoPromptSuggestions.id, suggestion.id),
          eq(geoPromptSuggestions.organizationId, organizationId),
          eq(geoPromptSuggestions.projectId, projectId),
          eq(geoPromptSuggestions.status, "pending")
        )
      );
  });
  const prompt =
    existing ??
    (await tx.query.geoPrompts.findFirst({
      where: eq(geoPrompts.id, promptId),
    }));
  if (!prompt) {
    throw new Error("Failed to create suggestion prompt");
  }
  return toTrackedPrompt(prompt);
}

export const acceptSuggestion = Effect.fn("geo.suggestions.accept")(function* (
  input: GeoSuggestionInput
) {
  const { projectId } = yield* requireGeoProject(input);
  return yield* Effect.tryPromise({
    try: () =>
      withSerialized(db, `geo-project:${projectId}`, async (tx) => {
        // Lease serializes accept/dismiss on this project's suggestions.
        const [suggestion] = await tx
          .select()
          .from(geoPromptSuggestions)
          .where(
            and(
              eq(geoPromptSuggestions.id, input.suggestionId),
              eq(geoPromptSuggestions.organizationId, input.organizationId),
              eq(geoPromptSuggestions.projectId, projectId),
              eq(geoPromptSuggestions.status, "pending")
            )
          );
        if (!suggestion) {
          throw new GeoSuggestionNotFoundError({
            suggestionId: input.suggestionId,
          });
        }
        const prompt = await acceptSuggestionInTx(
          tx,
          input.organizationId,
          projectId,
          suggestion
        );
        return { projectId, prompt, suggestion };
      }),
    catch: (cause) =>
      cause instanceof GeoSuggestionNotFoundError
        ? cause
        : new GeoDatabaseError({ label: "accept suggestion", cause }),
  });
});

export const acceptAllSuggestions = Effect.fn("geo.suggestions.acceptAll")(
  function* (input: GeoScopeInput) {
    const { projectId } = yield* requireGeoProject(input);
    const pending = yield* geoDb("check pending suggestions", () =>
      db.query.geoPromptSuggestions.findFirst({
        columns: { id: true },
        where: and(
          eq(geoPromptSuggestions.organizationId, input.organizationId),
          eq(geoPromptSuggestions.projectId, projectId),
          eq(geoPromptSuggestions.status, "pending")
        ),
      })
    );
    if (!pending) {
      return { projectId, suggestions: [], accepted: 0 };
    }
    return yield* geoDb("accept all suggestions", () =>
      withSerialized(db, `geo-project:${projectId}`, async (tx) => {
        const suggestions = await tx
          .select()
          .from(geoPromptSuggestions)
          .where(
            and(
              eq(geoPromptSuggestions.organizationId, input.organizationId),
              eq(geoPromptSuggestions.projectId, projectId),
              eq(geoPromptSuggestions.status, "pending")
            )
          )
          .orderBy(
            asc(geoPromptSuggestions.createdAt),
            asc(geoPromptSuggestions.id)
          );
        // One prompt read + one write batch for the whole accept, so a
        // failure can't leave half the suggestions accepted.
        const prompts = await tx.query.geoPrompts.findMany({
          where: and(
            eq(geoPrompts.organizationId, input.organizationId),
            eq(geoPrompts.projectId, projectId)
          ),
        });
        const promptIdByKey = new Map(
          prompts.map((row) => [promptKey(row.prompt), row.id])
        );
        // First suggestion for a prompt key inserts the row; later duplicates
        // point at the same precomputed id.
        const plan = suggestions.map((suggestion) => {
          const key = promptKey(suggestion.prompt);
          const existingId = promptIdByKey.get(key);
          const promptId = existingId ?? crypto.randomUUID();
          if (existingId === undefined) {
            promptIdByKey.set(key, promptId);
          }
          return { suggestion, promptId, insertPrompt: !existingId };
        });
        const insertedKeys = new Set<string>();
        await runTx(tx, async (w) => {
          for (const { suggestion, promptId, insertPrompt } of plan) {
            const key = promptKey(suggestion.prompt);
            if (insertPrompt && !insertedKeys.has(key)) {
              insertedKeys.add(key);
              await w.insert(geoPrompts).values({
                id: promptId,
                organizationId: input.organizationId,
                projectId,
                prompt: suggestion.prompt,
                title: suggestion.title,
              });
            }
            await w
              .update(geoPromptSuggestions)
              .set({ status: "accepted", acceptedPromptId: promptId })
              .where(
                and(
                  eq(geoPromptSuggestions.id, suggestion.id),
                  eq(geoPromptSuggestions.organizationId, input.organizationId),
                  eq(geoPromptSuggestions.projectId, projectId),
                  eq(geoPromptSuggestions.status, "pending")
                )
              );
          }
        });
        return { projectId, suggestions, accepted: suggestions.length };
      })
    );
  }
);

export const dismissSuggestion = Effect.fn("geo.suggestions.dismiss")(
  function* (input: GeoSuggestionInput) {
    const { projectId } = yield* requireGeoProject(input);
    const [row] = yield* geoDb("dismiss suggestion", () =>
      db
        .update(geoPromptSuggestions)
        .set({ status: "dismissed" })
        .where(
          and(
            eq(geoPromptSuggestions.id, input.suggestionId),
            eq(geoPromptSuggestions.organizationId, input.organizationId),
            eq(geoPromptSuggestions.projectId, projectId),
            eq(geoPromptSuggestions.status, "pending")
          )
        )
        .returning({ id: geoPromptSuggestions.id })
    );
    if (!row) {
      return yield* Effect.fail(
        new GeoSuggestionNotFoundError({ suggestionId: input.suggestionId })
      );
    }
    return { dismissed: true, suggestionId: row.id };
  }
);
