import type {
  ContentPublication,
  PublicationAncestryValidator,
  PublicationSyncResult,
  PublicationSyncRepair,
  ReconcileContentPublicationParams,
  RecordContentPublicationParams,
} from "@notra/ai/types/content-publication";
import { sanitizeMarkdownHtml } from "@notra/ai/utils/sanitize";
import { isD1, runTx, withSerialized } from "@notra/db/d1/exec";
import { db } from "@notra/db/drizzle";
import {
  contentPublications,
  githubAppInstallations,
  githubIntegrations,
  posts,
} from "@notra/db/schema";
import { and, desc, eq, gt, ne, or, sql } from "drizzle-orm";
import { marked } from "marked";
import { customAlphabet } from "nanoid";

const generatePublicationId = customAlphabet(
  "abcdefghijklmnopqrstuvwxyz0123456789",
  16
);

function pullRequestLockKey(repository: string, pullRequestNumber: number) {
  return `${repository.toLowerCase()}#${pullRequestNumber}`;
}

// The post-scoped lease serializes publication writes per post — the D1
// equivalent of the post row FOR UPDATE the pg version takes. record and
// close acquire it nested inside the PR lease (PR key first, post key
// second everywhere, so no two writers can wait on each other); sync
// acquires it alone.
function postLeaseKey(postId: string) {
  return `content-publication:post:${postId}`;
}

function toPublication(
  row: {
    id: string;
    postId: string;
    repositoryId: string;
    owner: string;
    repo: string;
    path: string;
    branch: string;
    pullRequestNumber: number;
    pullRequestUrl: string;
    headSha: string | null;
    status: ContentPublication["status"];
  },
  post?: {
    contentType: string;
    title: string;
    markdown: string | null;
  } | null
): ContentPublication {
  return {
    ...row,
    contentType:
      (post?.contentType as ContentPublication["contentType"]) ?? null,
    title: post?.title ?? null,
    markdown: post?.markdown ?? null,
  };
}

export async function recordContentPublication(
  params: RecordContentPublicationParams,
  publishedAt: string
) {
  const id = generatePublicationId();
  const status = params.status ?? "open";
  return await withSerialized(
    db,
    // Lease serializes publication writes for this pull request.
    `content-publication:${pullRequestLockKey(`${params.owner}/${params.repo}`, params.pullRequestNumber)}`,
    async (tx) => {
      const run = async () => {
        const newer = await tx.query.contentPublications.findFirst({
          where: and(
            eq(contentPublications.organizationId, params.organizationId),
            eq(contentPublications.postId, params.postId),
            gt(contentPublications.createdAt, new Date(publishedAt)),
            or(
              ne(contentPublications.repositoryId, params.repositoryId),
              ne(
                contentPublications.pullRequestNumber,
                params.pullRequestNumber
              )
            )
          ),
          columns: { id: true },
        });
        if (newer) {
          return null;
        }

        const existingTarget = await tx.query.contentPublications.findFirst({
          where: and(
            eq(contentPublications.repositoryId, params.repositoryId),
            eq(contentPublications.pullRequestNumber, params.pullRequestNumber)
          ),
        });
        // Check the target before retiring the post's current mapping. A stale
        // terminal retry and a PR already owned by another post are both no-ops.
        if (
          existingTarget &&
          (existingTarget.organizationId !== params.organizationId ||
            existingTarget.postId !== params.postId ||
            existingTarget.status !== "open")
        ) {
          return null;
        }

        // Reads are done under the lease. The supersede update plus the upsert
        // commit as one batch on D1. The onConflictDoUpdate is unfolded into a
        // plain update-by-id: the existingTarget read above already proved the
        // conflict row is open and owned by this post, and the lease keeps that
        // true until the batch lands. This also drops the pg-only SQL
        // (is not distinct from / greatest / ::timestamp) from the D1 path.
        const publishedAtDate = new Date(publishedAt);
        return await runTx(tx, async (w) => {
          if (status === "open") {
            // A post keeps one open publication. Republishing after its pull
            // request closed, or into another repository, supersedes the older
            // row instead of violating contentPublications_open_post_uidx.
            await w
              .update(contentPublications)
              .set({ status: "closed", updatedAt: new Date() })
              .where(
                and(
                  eq(contentPublications.organizationId, params.organizationId),
                  eq(contentPublications.postId, params.postId),
                  eq(contentPublications.status, "open"),
                  or(
                    ne(contentPublications.repositoryId, params.repositoryId),
                    ne(
                      contentPublications.pullRequestNumber,
                      params.pullRequestNumber
                    )
                  )
                )
              );
          }

          if (existingTarget) {
            // Advance a republish only from its recorded baseline. Replays must
            // not overwrite a newer publish or a concurrent content sync. This is
            // the pg `headSha is not distinct from ... and createdAt <= ...`
            // comparison evaluated against the row read under the lease.
            const onRecordedBaseline =
              (existingTarget.headSha ?? null) ===
                (params.previousHeadSha ?? null) &&
              existingTarget.createdAt.getTime() <= publishedAtDate.getTime();
            const headSha = onRecordedBaseline
              ? (params.headSha ?? existingTarget.headSha)
              : existingTarget.headSha;
            const createdAt =
              existingTarget.createdAt.getTime() > publishedAtDate.getTime()
                ? existingTarget.createdAt
                : publishedAtDate;
            await w
              .update(contentPublications)
              .set({
                owner: params.owner,
                repo: params.repo,
                path: params.path,
                branch: params.branch,
                pullRequestUrl: params.pullRequestUrl,
                headSha,
                status,
                createdAt,
                updatedAt: new Date(),
              })
              .where(eq(contentPublications.id, existingTarget.id));
            return {
              id: existingTarget.id,
              postId: existingTarget.postId,
              repositoryId: existingTarget.repositoryId,
              owner: params.owner,
              repo: params.repo,
              path: params.path,
              branch: params.branch,
              pullRequestNumber: params.pullRequestNumber,
              pullRequestUrl: params.pullRequestUrl,
              headSha,
              status,
            };
          }

          await w.insert(contentPublications).values({
            id,
            organizationId: params.organizationId,
            postId: params.postId,
            repositoryId: params.repositoryId,
            owner: params.owner,
            repo: params.repo,
            path: params.path,
            branch: params.branch,
            pullRequestNumber: params.pullRequestNumber,
            pullRequestUrl: params.pullRequestUrl,
            headSha: params.headSha ?? null,
            status,
            createdAt: publishedAtDate,
          });
          return {
            id,
            postId: params.postId,
            repositoryId: params.repositoryId,
            owner: params.owner,
            repo: params.repo,
            path: params.path,
            branch: params.branch,
            pullRequestNumber: params.pullRequestNumber,
            pullRequestUrl: params.pullRequestUrl,
            headSha: params.headSha ?? null,
            status,
          };
        });
      };
      if (isD1(tx)) {
        // The nested post lease excludes a repair the same way the post row
        // lock did on pg; syncContentPublication serializes on this key.
        return await withSerialized(tx, postLeaseKey(params.postId), run);
      }
      // pg: publication creation and content synchronization lock the post
      // first, serializing ownership changes with revision-guarded writes.
      await tx
        .select({ id: posts.id })
        .from(posts)
        .where(
          and(
            eq(posts.id, params.postId),
            eq(posts.organizationId, params.organizationId)
          )
        )
        .for("update");
      return await run();
    }
  );
}

/**
 * The delayed retry of a publication write that failed at publish time. The
 * post may have been published again since, and replaying the older write
 * would close that newer mapping, so it is skipped then.
 */
export async function reconcileContentPublication({
  publication,
  publishedAt,
}: ReconcileContentPublicationParams) {
  return await recordContentPublication(publication, publishedAt);
}

/** Atomically updates a post and its publication revision if it still owns the post. */
export async function syncContentPublication(
  repair: PublicationSyncRepair,
  isAncestor: PublicationAncestryValidator
): Promise<PublicationSyncResult> {
  const snapshot = await db.query.contentPublications.findFirst({
    where: and(
      eq(contentPublications.id, repair.publicationId),
      eq(contentPublications.organizationId, repair.organizationId),
      eq(contentPublications.postId, repair.postId)
    ),
    columns: { headSha: true, status: true },
  });
  if (!snapshot || snapshot.status !== "open") {
    return { status: "superseded" };
  }
  if (snapshot.headSha === repair.commitSha) {
    return { status: "synchronized", markdown: repair.markdown };
  }
  // Null is an explicit initial baseline. Otherwise only move forwards along
  // the PR's commit graph; manual and unrelated intermediary commits are safe.
  if (
    snapshot.headSha !== null &&
    !(await isAncestor(snapshot.headSha, repair.commitSha))
  ) {
    return { status: "superseded" };
  }
  return await withSerialized(
    db,
    // The post lease serializes the repair against record and close; on pg
    // the advisory on this key plus the row locks below do the same.
    postLeaseKey(repair.postId),
    async (tx) => {
      // pg: lock the post row, then the publication row — the order and the
      // FOR UPDATE strength the pre-D1 version used.
      if (!isD1(tx)) {
        await tx
          .select({ id: posts.id })
          .from(posts)
          .where(
            and(
              eq(posts.id, repair.postId),
              eq(posts.organizationId, repair.organizationId)
            )
          )
          .for("update");
      }
      const publicationQuery = tx
        .select({
          id: contentPublications.id,
          headSha: contentPublications.headSha,
        })
        .from(contentPublications)
        .where(
          and(
            eq(contentPublications.id, repair.publicationId),
            eq(contentPublications.organizationId, repair.organizationId),
            eq(contentPublications.postId, repair.postId),
            eq(contentPublications.status, "open")
          )
        );
      const [publication] = isD1(tx)
        ? await publicationQuery
        : await publicationQuery.for("update");
      if (!publication) {
        return { status: "superseded" } as const;
      }
      // Idempotent repair: do not overwrite post content after this revision was
      // already recorded by a successful newer execution.
      if (publication.headSha === repair.commitSha) {
        return { status: "synchronized", markdown: repair.markdown } as const;
      }
      if (publication.headSha !== snapshot.headSha) {
        return { status: "retry" } as const;
      }

      // Post content and the publication revision land together. The post
      // update is inlined rather than updatePostRecord because .returning()
      // cannot run inside a D1 batch; only title + markdown change here.
      await runTx(tx, async (w) => {
        const postUpdates: Record<string, string> = {
          content: sanitizeMarkdownHtml(await marked.parse(repair.markdown)),
          markdown: repair.markdown,
        };
        if (repair.title !== undefined) {
          postUpdates.title = repair.title;
        }
        await w
          .update(posts)
          .set(postUpdates)
          .where(
            and(
              eq(posts.id, repair.postId),
              eq(posts.organizationId, repair.organizationId)
            )
          );
        await w
          .update(contentPublications)
          .set({
            headSha: repair.commitSha,
            branch: repair.branch,
            updatedAt: new Date(),
          })
          .where(eq(contentPublications.id, repair.publicationId));
      });
      return { status: "synchronized", markdown: repair.markdown } as const;
    }
  );
}

export async function closeContentPublicationForPullRequest(params: {
  owner: string;
  repo: string;
  pullRequestNumber: number;
  merged: boolean;
  repositoryId?: string;
}) {
  return await withSerialized(
    db,
    `content-publication:${pullRequestLockKey(`${params.owner}/${params.repo}`, params.pullRequestNumber)}`,
    async (tx) => {
      const match = and(
        sql`lower(${contentPublications.owner}) = ${params.owner.toLowerCase()}`,
        sql`lower(${contentPublications.repo}) = ${params.repo.toLowerCase()}`,
        eq(contentPublications.pullRequestNumber, params.pullRequestNumber),
        params.repositoryId
          ? eq(contentPublications.repositoryId, params.repositoryId)
          : undefined,
        eq(contentPublications.status, "open")
      );
      const close = async () => {
        const rows = await tx
          .update(contentPublications)
          .set({
            status: params.merged ? "merged" : "closed",
            updatedAt: new Date(),
          })
          .where(match)
          .returning({ id: contentPublications.id });
        return rows.length;
      };
      if (!isD1(tx)) {
        // pg: the UPDATE takes the row locks main relied on to serialize
        // against a repair holding the same publication FOR UPDATE.
        return await close();
      }
      // D1: also hold each candidate's post lease so a close excludes a
      // repair on the same publication. The candidate set is stable here:
      // a post's publication rows never change postId, and the only writer
      // that could add one (record) already waits on the PR lease above.
      const candidates = await tx
        .select({ postId: contentPublications.postId })
        .from(contentPublications)
        .where(match);
      const postIds = [...new Set(candidates.map((row) => row.postId))].sort();
      return await postIds.reduceRight(
        (next, postId) => () => withSerialized(tx, postLeaseKey(postId), next),
        close
      )();
    }
  );
}

export async function findOpenContentPublicationByPullRequest(params: {
  owner: string;
  repo: string;
  pullRequestNumber: number;
  installationId: string;
  githubRepositoryId: string;
}): Promise<(ContentPublication & { organizationId: string }) | null> {
  const [row] = await db
    .select({ publication: contentPublications })
    .from(contentPublications)
    .innerJoin(
      githubIntegrations,
      eq(contentPublications.repositoryId, githubIntegrations.id)
    )
    .innerJoin(
      githubAppInstallations,
      eq(githubIntegrations.githubAppInstallationId, githubAppInstallations.id)
    )
    .where(
      and(
        eq(githubAppInstallations.installationId, params.installationId),
        eq(githubAppInstallations.enabled, true),
        eq(githubIntegrations.enabled, true),
        eq(githubIntegrations.repositoryEnabled, true),
        eq(githubIntegrations.githubRepositoryId, params.githubRepositoryId),
        sql`lower(${contentPublications.owner}) = ${params.owner.toLowerCase()}`,
        sql`lower(${contentPublications.repo}) = ${params.repo.toLowerCase()}`,
        eq(contentPublications.pullRequestNumber, params.pullRequestNumber),
        eq(contentPublications.status, "open")
      )
    )
    .limit(1);
  const publication = row?.publication;
  if (!publication) {
    return null;
  }
  const post = await db.query.posts.findFirst({
    where: and(
      eq(posts.id, publication.postId),
      eq(posts.organizationId, publication.organizationId)
    ),
    columns: {
      contentType: true,
      title: true,
      markdown: true,
    },
  });
  return {
    ...toPublication(publication, post),
    organizationId: publication.organizationId,
  };
}

export async function findContentPublicationForPullRequest(params: {
  organizationId: string;
  owner: string;
  repo: string;
  pullRequestNumber: number;
}): Promise<ContentPublication | null> {
  const publication = await db.query.contentPublications.findFirst({
    where: and(
      eq(contentPublications.organizationId, params.organizationId),
      sql`lower(${contentPublications.owner}) = ${params.owner.toLowerCase()}`,
      sql`lower(${contentPublications.repo}) = ${params.repo.toLowerCase()}`,
      eq(contentPublications.pullRequestNumber, params.pullRequestNumber),
      eq(contentPublications.status, "open")
    ),
    orderBy: [desc(contentPublications.updatedAt)],
  });
  if (!publication) {
    return null;
  }
  const post = await db.query.posts.findFirst({
    where: and(
      eq(posts.id, publication.postId),
      eq(posts.organizationId, params.organizationId)
    ),
    columns: {
      contentType: true,
      title: true,
      markdown: true,
    },
  });
  return toPublication(publication, post);
}

export async function findOpenContentPublicationForPost(params: {
  organizationId: string;
  postId: string;
}): Promise<ContentPublication | null> {
  const publication = await db.query.contentPublications.findFirst({
    where: and(
      eq(contentPublications.organizationId, params.organizationId),
      eq(contentPublications.postId, params.postId),
      eq(contentPublications.status, "open")
    ),
  });
  if (!publication) {
    return null;
  }
  const post = await db.query.posts.findFirst({
    where: and(
      eq(posts.id, publication.postId),
      eq(posts.organizationId, params.organizationId)
    ),
    columns: {
      contentType: true,
      title: true,
      markdown: true,
    },
  });
  return toPublication(publication, post);
}
