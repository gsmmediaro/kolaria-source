import { randomBytes } from "node:crypto";

import { runTx, withSerialized } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import {
  githubAppInstallations,
  githubIntegrations,
  repositoryOutputs,
} from "@notra/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import { customAlphabet } from "nanoid";

import { encryptToken } from "../crypto/token-encryption";
import {
  GitHubInstallationMissingError,
  GitHubPersistenceError,
  GitHubRepositoryConflictError,
} from "../schemas/github-operations";
import type { SaveGitHubRepositorySelectionParams } from "../types/github-operations";
import { planGitHubRepositorySelection } from "./plan-github-repository-selection";

const nanoid = customAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 16);

export const saveGitHubRepositorySelection = Effect.fn(
  "GitHub.saveRepositorySelection"
)((params: SaveGitHubRepositorySelectionParams) =>
  Effect.tryPromise({
    try: () =>
      // Lease serializes selection changes for this organization, including
      // saves where no repository records exist yet (the row lock covered the
      // empty case; the lease covers it too).
      withSerialized(
        db,
        `github-repo-selection:${params.organizationId}`,
        async (tx) => {
          const installations = await tx
            .select({ id: githubAppInstallations.id })
            .from(githubAppInstallations)
            .where(
              and(
                eq(
                  githubAppInstallations.organizationId,
                  params.organizationId
                ),
                eq(githubAppInstallations.enabled, true),
                inArray(githubAppInstallations.id, params.installationRecordIds)
              )
            );
          const installationIds = new Set(
            installations.map((installation) => installation.id)
          );
          if (
            installationIds.size !== params.installationRecordIds.length ||
            params.repositories.some(
              (selected) => !installationIds.has(selected.installationRecordId)
            )
          ) {
            throw new GitHubInstallationMissingError({
              organizationId: params.organizationId,
            });
          }

          const existing = await tx
            .select({
              id: githubIntegrations.id,
              owner: githubIntegrations.owner,
              repo: githubIntegrations.repo,
              githubRepositoryId: githubIntegrations.githubRepositoryId,
              githubAppInstallationId:
                githubIntegrations.githubAppInstallationId,
            })
            .from(githubIntegrations)
            .where(eq(githubIntegrations.organizationId, params.organizationId))
            .orderBy(githubIntegrations.id);
          const { selections, deselectedIds } = planGitHubRepositorySelection(
            existing,
            params
          );
          // Reads are done under the lease; the disable + upsert + outputs
          // write set commits as one batch on D1.
          if (selections.length === 0) {
            if (!params.preserveExisting && deselectedIds.length > 0) {
              await runTx(tx, (w) =>
                w
                  .update(githubIntegrations)
                  .set({ enabled: false, repositoryEnabled: false })
                  .where(
                    and(
                      eq(
                        githubIntegrations.organizationId,
                        params.organizationId
                      ),
                      inArray(githubIntegrations.id, deselectedIds)
                    )
                  )
              );
            }
            return;
          }
          const prepared = selections.map((selection) => ({
            ...selection,
            id: selection.integrationId ?? nanoid(),
          }));
          const rows = prepared.map(
            ({ repository, installationRecordId, integrationId, id }) => ({
              id,
              organizationId: params.organizationId,
              createdByUserId: params.userId,
              displayName: repository.fullName,
              owner: repository.owner,
              repo: repository.name,
              defaultBranch: repository.defaultBranch,
              encryptedToken: null,
              githubAppInstallationId: installationRecordId,
              githubRepositoryId: repository.id,
              githubRepositoryPrivate: repository.private,
              repositoryEnabled: true,
              enabled: true,
              encryptedWebhookSecret: integrationId
                ? null
                : encryptToken(randomBytes(32).toString("hex")),
            })
          );
          const outputs = prepared.flatMap(({ id, integrationId }) =>
            integrationId
              ? []
              : [
                  {
                    id: nanoid(),
                    repositoryId: id,
                    outputType: "changelog",
                    enabled: true,
                    config: null,
                  },
                  {
                    id: nanoid(),
                    repositoryId: id,
                    outputType: "blog_post",
                    enabled: true,
                    config: null,
                  },
                  {
                    id: nanoid(),
                    repositoryId: id,
                    outputType: "twitter_post",
                    enabled: false,
                    config: null,
                  },
                ]
          );
          // One batch: disable + upsert + outputs land together or not at all.
          await runTx(tx, async (w) => {
            if (!params.preserveExisting && deselectedIds.length > 0) {
              await w
                .update(githubIntegrations)
                .set({ enabled: false, repositoryEnabled: false })
                .where(
                  and(
                    eq(
                      githubIntegrations.organizationId,
                      params.organizationId
                    ),
                    inArray(githubIntegrations.id, deselectedIds)
                  )
                );
            }
            await w
              .insert(githubIntegrations)
              .values(rows)
              .onConflictDoUpdate({
                target: githubIntegrations.id,
                set: {
                  owner: sql`excluded.owner`,
                  repo: sql`excluded.repo`,
                  encryptedToken: null,
                  githubAppInstallationId: sql`excluded.github_app_installation_id`,
                  githubRepositoryId: sql`excluded.github_repository_id`,
                  githubRepositoryPrivate: sql`excluded.github_repository_private`,
                  ...(!params.preserveExisting
                    ? { repositoryEnabled: true, enabled: true }
                    : {}),
                },
                setWhere: eq(
                  githubIntegrations.organizationId,
                  params.organizationId
                ),
              });
            if (outputs.length > 0) {
              await w.insert(repositoryOutputs).values(outputs);
            }
          });
        }
      ),
    catch: (cause) =>
      cause instanceof GitHubRepositoryConflictError ||
      cause instanceof GitHubInstallationMissingError
        ? cause
        : new GitHubPersistenceError({
            operation: "saveRepositorySelection",
            cause,
          }),
  })
);
