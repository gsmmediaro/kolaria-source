// GENERATED FILE. Do not edit by hand.
// Source: ./schema.ts (PostgreSQL). Regenerate with:
//   bun run src/scripts/gen-sqlite-schema.ts
// D1/SQLite dialect port. See reports/kolaria-d1-plan.md for the mapping.

import { desc, relations, sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import {
  AGENT_FEEDBACK_KINDS,
  AGENT_FEEDBACK_SENTIMENTS,
  AGENT_FEEDBACK_SOURCES,
  AGENT_FEEDBACK_STATUSES,
} from "./constants/agent-feedback";
import {
  BLOG_POST_SUBTYPES,
  CONTENT_PUBLICATION_STATUSES,
} from "./constants/content";
import { GEO_PERSONA_MEMORY_KINDS } from "./constants/geo-personas";
import { GEO_PROSPECT_REPORT_STATUSES } from "./constants/geo-prospect-reports";
import {
  GEO_CONTENT_BRIEF_STATUSES,
  GEO_WRITER_SOURCE_KINDS,
} from "./constants/geo-writer";
import type { AgentFeedbackMetadata } from "./types/agent-feedback";
import type {
  AgentReadinessIssue,
  AgentReadinessScoreBreakdown,
} from "./types/agent-readiness";
import type { GeoCheckGrounding } from "./types/geo-checks";
import type {
  GeoPersonaProfile,
  GeoPersonaSnapshot,
} from "./types/geo-personas";
import type { GeoProspectReportJson } from "./types/geo-prospect-report";
import {
  GEO_SCAN_EVENT_STATUSES,
  GEO_SCAN_EVENT_STEPS,
  type GeoScanPlanSnapshot,
  type GeoScanPlanSummary,
  type GeoScanUsageByRole,
} from "./types/geo-scan";
import type { GeoContentBriefJson } from "./types/geo-writer";
import type { GoogleSearchConsoleQuery } from "./types/google-search-console";
import type { PostGitHubPublish } from "./types/post-github-publish";

const lookbackWindowEnum = (column: string) =>
  text(column).$type<
    | "current_day"
    | "yesterday"
    | "last_7_days"
    | "last_14_days"
    | "last_30_days"
  >();
const lookbackWindowEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    (
      | "current_day"
      | "yesterday"
      | "last_7_days"
      | "last_14_days"
      | "last_30_days"
    )[]
  >();

const postStatusEnum = (column: string) =>
  text(column).$type<"draft" | "published">();
const postStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<("draft" | "published")[]>();

const postCollectionSourceEnum = (column: string) =>
  text(column).$type<
    "manual" | "chat" | "schedule" | "automation" | "api" | "backfill"
  >();
const postCollectionSourceEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("manual" | "chat" | "schedule" | "automation" | "api" | "backfill")[]
  >();

const postCollectionNameSourceEnum = (column: string) =>
  text(column).$type<"generated" | "user" | "backfill">();
const postCollectionNameSourceEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<("generated" | "user" | "backfill")[]>();

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .default(false)
    .notNull(),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .defaultNow()
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  role: text("role"),
  banned: integer("banned", { mode: "boolean" }).default(false),
  banReason: text("ban_reason"),
  banExpires: integer("ban_expires", { mode: "timestamp_ms" }),
  hidePersonalData: integer("hide_personal_data", { mode: "boolean" })
    .default(false)
    .notNull(),
  showAgentStats: integer("show_agent_stats", { mode: "boolean" })
    .default(false)
    .notNull(),
  workosUserId: text("workos_user_id").unique(),
});

export const userBackupCodes = sqliteTable(
  "user_backup_codes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("user_backup_codes_userId_idx").on(table.userId),
    uniqueIndex("user_backup_codes_userId_codeHash_uidx").on(
      table.userId,
      table.codeHash
    ),
  ]
);

export const chatSessions = sqliteTable(
  "chat_sessions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    contentId: text("content_id").references(() => posts.id, {
      onDelete: "cascade",
    }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    messages: text("messages", { mode: "json" })
      .notNull()
      .default(sql`'[]'`),
    pinnedAt: integer("pinned_at", { mode: "timestamp_ms" }),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    externalChannelSource: text("external_channel_source"),
    externalChannelId: text("external_channel_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("chatSessions_organizationId_idx").on(table.organizationId),
    index("chatSessions_organizationId_deletedAt_idx").on(
      table.organizationId,
      table.deletedAt
    ),
    index("chatSessions_org_project_idx").on(
      table.projectId,
      table.organizationId
    ),
    index("chatSessions_org_content_deleted_updated_idx").on(
      table.organizationId,
      table.contentId,
      table.deletedAt,
      table.updatedAt
    ),
    uniqueIndex("chatSessions_org_externalChannel_uidx")
      .on(
        table.organizationId,
        table.externalChannelSource,
        table.externalChannelId
      )
      .where(
        sql`${table.externalChannelSource} IN ('discord', 'slack') AND ${table.externalChannelId} IS NOT NULL AND ${table.deletedAt} IS NULL`
      ),
  ]
);

export const agentSessions = sqliteTable(
  "agent_sessions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    chatId: text("chat_id").references(() => chatSessions.id, {
      onDelete: "cascade",
    }),
    surface: text("surface").notNull(),
    contentId: text("content_id"),
    collectionId: text("collection_id"),
    eveSessionId: text("eve_session_id").notNull(),
    continuationToken: text("continuation_token"),
    streamIndex: integer("stream_index").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("agentSessions_eveSessionId_uidx").on(table.eveSessionId),
    index("agentSessions_organizationId_idx").on(table.organizationId),
    index("agentSessions_chatId_idx").on(table.chatId),
  ]
);

export const chatAttachments = sqliteTable(
  "chat_attachments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull().unique(),
    filename: text("filename").notNull(),
    mediaType: text("media_type").notNull(),
    size: integer("size").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("chatAttachments_organizationId_createdAt_idx").on(
      table.organizationId,
      table.createdAt
    ),
    index("chatAttachments_userId_idx").on(table.userId),
  ]
);

export const socialConnections = sqliteTable(
  "social_connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    scope: text("scope"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("socialConnections_userId_provider_uidx").on(
      table.userId,
      table.provider
    ),
    index("socialConnections_userId_idx").on(table.userId),
    index("socialConnections_provider_providerAccountId_idx").on(
      table.provider,
      table.providerAccountId
    ),
  ]
);

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  metadata: text("metadata"),
  heardAboutNotraSource: text("heard_about_notra_source"),
  heardAboutNotraOther: text("heard_about_notra_other"),
  geoIngestTokenGeneration: integer("geo_ingest_token_generation")
    .notNull()
    .default(1),
  feedbackIngestTokenGeneration: integer("feedback_ingest_token_generation")
    .notNull()
    .default(1),
  onboardingCompleted: integer("onboarding_completed", { mode: "boolean" })
    .default(false)
    .notNull(),
  onboardingDismissed: integer("onboarding_dismissed", { mode: "boolean" })
    .default(false)
    .notNull(),
  onboardingAgentRan: integer("onboarding_agent_ran", { mode: "boolean" })
    .default(false)
    .notNull(),
  onboardingAgentStartedAt: integer("onboarding_agent_started_at", {
    mode: "timestamp_ms",
  }),
  workosOrgId: text("workos_org_id").unique(),
});

export const members = sqliteTable(
  "members",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").default("member").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("members_organizationId_idx").on(table.organizationId),
    index("members_userId_idx").on(table.userId),
    uniqueIndex("members_organizationId_userId_uidx").on(
      table.organizationId,
      table.userId
    ),
  ]
);

export const githubAppInstallations = sqliteTable(
  "github_app_installations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    installationId: text("installation_id").notNull(),
    accountId: text("account_id").notNull(),
    accountLogin: text("account_login").notNull(),
    accountName: text("account_name"),
    accountAvatarUrl: text("account_avatar_url").notNull(),
    accountType: text("account_type").notNull(),
    repositorySelection: text("repository_selection"),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("githubAppInstallations_organizationId_idx").on(table.organizationId),
    index("githubAppInstallations_createdByUserId_idx").on(
      table.createdByUserId
    ),
    uniqueIndex("githubAppInstallations_organization_installation_uidx").on(
      table.organizationId,
      table.installationId
    ),
  ]
);

export const githubIntegrations = sqliteTable(
  "github_integrations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    encryptedToken: text("encrypted_token"),
    githubAppInstallationId: text("github_app_installation_id").references(
      () => githubAppInstallations.id,
      { onDelete: "cascade" }
    ),
    githubRepositoryId: text("github_repository_id"),
    githubRepositoryPrivate: integer("github_repository_private", {
      mode: "boolean",
    }),
    owner: text("owner"),
    repo: text("repo"),
    defaultBranch: text("default_branch"),
    repositoryEnabled: integer("repository_enabled", { mode: "boolean" })
      .default(true)
      .notNull(),
    encryptedWebhookSecret: text("encrypted_webhook_secret"),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("githubIntegrations_organizationId_idx").on(table.organizationId),
    index("githubIntegrations_createdByUserId_idx").on(table.createdByUserId),
    uniqueIndex("githubIntegrations_organization_owner_repo_uidx").on(
      table.organizationId,
      table.owner,
      table.repo
    ),
  ]
);

export const linearIntegrations = sqliteTable(
  "linear_integrations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    encryptedAccessToken: text("encrypted_access_token"),
    linearOrganizationId: text("linear_organization_id").notNull(),
    linearOrganizationName: text("linear_organization_name"),
    linearTeamId: text("linear_team_id"),
    linearTeamName: text("linear_team_name"),
    encryptedWebhookSecret: text("encrypted_webhook_secret"),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("linearIntegrations_organizationId_idx").on(table.organizationId),
    index("linearIntegrations_createdByUserId_idx").on(table.createdByUserId),
    uniqueIndex("linearIntegrations_org_linearOrg_team_uidx").on(
      table.organizationId,
      table.linearOrganizationId,
      table.linearTeamId
    ),
    uniqueIndex("linearIntegrations_org_linearOrg_no_team_uidx")
      .on(table.organizationId, table.linearOrganizationId)
      .where(sql`${table.linearTeamId} IS NULL`),
  ]
);

export const slackIntegrations = sqliteTable(
  "slack_integrations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    encryptedBotToken: text("encrypted_bot_token").notNull(),
    slackTeamId: text("slack_team_id").notNull(),
    slackTeamName: text("slack_team_name"),
    slackBotUserId: text("slack_bot_user_id"),
    allowedChannelIds: text("allowed_channel_ids", { mode: "json" }).$type<
      string[] | null
    >(),
    notificationChannelId: text("notification_channel_id"),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("slackIntegrations_organizationId_idx").on(table.organizationId),
    index("slackIntegrations_createdByUserId_idx").on(table.createdByUserId),
    uniqueIndex("slackIntegrations_teamId_uidx").on(table.slackTeamId),
  ]
);

export const granolaIntegrations = sqliteTable(
  "granola_integrations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    encryptedApiKey: text("encrypted_api_key").notNull(),
    workspaceName: text("workspace_name"),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("granolaIntegrations_organizationId_idx").on(table.organizationId),
    index("granolaIntegrations_createdByUserId_idx").on(table.createdByUserId),
  ]
);

export const mcpServerIntegrations = sqliteTable(
  "mcp_server_integrations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    description: text("description"),
    resourceType: text("resource_type")
      .$type<"connection" | "store_listing">()
      .default("connection")
      .notNull(),
    author: text("author"),
    websiteUrl: text("website_url"),
    brandColor: text("brand_color"),
    logoLightUrl: text("logo_light_url"),
    logoDarkUrl: text("logo_dark_url"),
    bannerUrl: text("banner_url"),
    slug: text("slug"),
    category: text("category"),
    storeFeaturedAt: integer("store_featured_at", { mode: "timestamp_ms" }),
    storeSourceIntegrationId: text("store_source_integration_id"),
    storeStatus: text("store_status").default("draft").notNull(),
    reviewNote: text("review_note"),
    submittedAt: integer("submitted_at", { mode: "timestamp_ms" }),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
    authType: text("auth_type").default("none").notNull(),
    encryptedHeaders: text("encrypted_headers", { mode: "json" })
      .$type<Record<string, string>>()
      .default(sql`'{}'`)
      .notNull(),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    lastToolSyncAt: integer("last_tool_sync_at", { mode: "timestamp_ms" }),
    toolSyncStatus: text("tool_sync_status").default("idle").notNull(),
    toolSyncError: text("tool_sync_error"),
    indexedToolCount: integer("indexed_tool_count").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "mcpServerIntegrations_authType_check",
      sql`${table.authType} IN ('none', 'headers', 'oauth')`
    ),
    check(
      "mcpServerIntegrations_storeStatus_check",
      sql`${table.storeStatus} IN ('draft', 'pending_review', 'live', 'rejected')`
    ),
    check(
      "mcpServerIntegrations_resourceType_check",
      sql`${table.resourceType} IN ('connection', 'store_listing')`
    ),
    check(
      "mcpServerIntegrations_category_check",
      sql`${table.category} IS NULL OR ${table.category} IN ('AI', 'Source control', 'Project management', 'Communication', 'Design', 'Notes', 'Deploys', 'Productivity', 'Marketing', 'Publishing')`
    ),
    check(
      "mcpServerIntegrations_resourceState_check",
      sql`(
        (${table.resourceType} = 'store_listing' AND ${table.storeSourceIntegrationId} IS NULL)
        OR
        (${table.resourceType} = 'connection' AND ${table.storeStatus} = 'draft' AND ${table.reviewNote} IS NULL AND ${table.submittedAt} IS NULL AND ${table.reviewedAt} IS NULL)
      )`
    ),
    index("mcpServerIntegrations_resourceType_idx").on(table.resourceType),
    index("mcpServerIntegrations_storeStatus_idx").on(table.storeStatus),
    index("mcpServerIntegrations_organizationId_idx").on(table.organizationId),
    index("mcpServerIntegrations_createdByUserId_idx").on(
      table.createdByUserId
    ),
    index("mcpServerIntegrations_storeSourceIntegrationId_idx").on(
      table.storeSourceIntegrationId
    ),
    uniqueIndex("mcpServerIntegrations_org_id_uidx").on(
      table.organizationId,
      table.id
    ),
    uniqueIndex("mcpServerIntegrations_org_resourceType_name_uidx").on(
      table.organizationId,
      table.resourceType,
      table.name
    ),
    uniqueIndex("mcpServerIntegrations_org_storeSource_uidx")
      .on(table.organizationId, table.storeSourceIntegrationId)
      .where(sql`${table.storeSourceIntegrationId} IS NOT NULL`),
    uniqueIndex("mcpServerIntegrations_storeListing_slug_uidx")
      .on(table.slug)
      .where(sql`${table.resourceType} = 'store_listing'`),
    foreignKey({
      columns: [table.storeSourceIntegrationId],
      foreignColumns: [table.id],
      name: "mcpServerIntegrations_storeSourceIntegrationId_fk",
    }).onDelete("set null"),
  ]
);

export const mcpOAuthCredentials = sqliteTable(
  "mcp_oauth_credentials",
  {
    serverIntegrationId: text("server_integration_id")
      .primaryKey()
      .references(() => mcpServerIntegrations.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    connectedByUserId: text("connected_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    encryptedTokens: text("encrypted_tokens").notNull(),
    encryptedClientInformation: text("encrypted_client_information"),
    encryptedAuthorizationServerInformation: text(
      "encrypted_authorization_server_information"
    ),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    accessTokenRefreshAt: integer("access_token_refresh_at", {
      mode: "timestamp_ms",
    }),
    status: text("status").default("connected").notNull(),
    tokenVersion: integer("token_version").default(1).notNull(),
    refreshLeaseId: text("refresh_lease_id"),
    refreshLeaseExpiresAt: integer("refresh_lease_expires_at", {
      mode: "timestamp_ms",
    }),
    lastRefreshedAt: integer("last_refreshed_at", { mode: "timestamp_ms" }),
    lastError: text("last_error"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "mcpOAuthCredentials_status_check",
      sql`${table.status} IN ('connected', 'refreshing', 'reauth_required')`
    ),
    index("mcpOAuthCredentials_organizationId_idx").on(table.organizationId),
    index("mcpOAuthCredentials_connectedByUserId_idx").on(
      table.connectedByUserId
    ),
    foreignKey({
      columns: [table.organizationId, table.serverIntegrationId],
      foreignColumns: [
        mcpServerIntegrations.organizationId,
        mcpServerIntegrations.id,
      ],
      name: "mcpOAuthCredentials_org_server_fk",
    }).onDelete("cascade"),
  ]
);

export const mcpOAuthPendingAuthorizations = sqliteTable(
  "mcp_oauth_pending_authorizations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serverIntegrationId: text("server_integration_id").references(
      () => mcpServerIntegrations.id,
      { onDelete: "cascade" }
    ),
    storeSourceIntegrationId: text("store_source_integration_id"),
    name: text("name").notNull(),
    url: text("url").notNull(),
    description: text("description"),
    callbackPath: text("callback_path").notNull(),
    stateHash: text("state_hash").notNull().unique(),
    encryptedState: text("encrypted_state").notNull(),
    encryptedCodeVerifier: text("encrypted_code_verifier"),
    encryptedClientInformation: text("encrypted_client_information"),
    encryptedAuthorizationServerInformation: text(
      "encrypted_authorization_server_information"
    ),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("mcpOAuthPendingAuthorizations_organizationId_idx").on(
      table.organizationId
    ),
    index("mcpOAuthPendingAuthorizations_userId_idx").on(table.userId),
    index("mcpOAuthPendingAuthorizations_serverIntegrationId_idx").on(
      table.serverIntegrationId
    ),
    index("mcpOAuthPendingAuthorizations_storeSourceIntegrationId_idx").on(
      table.storeSourceIntegrationId
    ),
    index("mcpOAuthPendingAuthorizations_expiresAt_idx").on(table.expiresAt),
    foreignKey({
      columns: [table.organizationId, table.serverIntegrationId],
      foreignColumns: [
        mcpServerIntegrations.organizationId,
        mcpServerIntegrations.id,
      ],
      name: "mcpOAuthPendingAuthorizations_org_server_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.storeSourceIntegrationId],
      foreignColumns: [mcpServerIntegrations.id],
      name: "mcpOAuthPendingAuthorizations_storeSourceIntegrationId_fk",
    }).onDelete("cascade"),
  ]
);

export const mcpToolIndex = sqliteTable(
  "mcp_tool_index",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    serverIntegrationId: text("server_integration_id")
      .notNull()
      .references(() => mcpServerIntegrations.id, { onDelete: "cascade" }),
    serverToolName: text("server_tool_name").notNull(),
    runtimeToolName: text("runtime_tool_name").notNull(),
    title: text("title"),
    description: text("description"),
    actionPhrasePresent: text("action_phrase_present"),
    actionPhrasePast: text("action_phrase_past"),
    inputSchema: text("input_schema", { mode: "json" }).notNull(),
    outputSchema: text("output_schema", { mode: "json" }),
    annotations: text("annotations", { mode: "json" }),
    meta: text("meta", { mode: "json" }),
    schemaHash: text("schema_hash").notNull(),
    searchText: text("search_text").notNull(),
    status: text("status").default("active").notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    lastIndexedAt: integer("last_indexed_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    errorMessage: text("error_message"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("mcpToolIndex_server_tool_uidx").on(
      table.serverIntegrationId,
      table.serverToolName
    ),
    uniqueIndex("mcpToolIndex_org_id_uidx").on(table.organizationId, table.id),
    uniqueIndex("mcpToolIndex_org_runtime_tool_uidx").on(
      table.organizationId,
      table.runtimeToolName
    ),
    index("mcpToolIndex_organizationId_status_idx").on(
      table.organizationId,
      table.status
    ),
    index("mcpToolIndex_serverIntegrationId_status_idx").on(
      table.serverIntegrationId,
      table.status
    ),

    foreignKey({
      columns: [table.organizationId, table.serverIntegrationId],
      foreignColumns: [
        mcpServerIntegrations.organizationId,
        mcpServerIntegrations.id,
      ],
      name: "mcpToolIndex_org_server_fk",
    }).onDelete("cascade"),
  ]
);

export const mcpSessionToolActivations = sqliteTable(
  "mcp_session_tool_activations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    surface: text("surface").notNull(),
    mcpToolIndexId: text("mcp_tool_index_id")
      .notNull()
      .references(() => mcpToolIndex.id, { onDelete: "cascade" }),
    runtimeToolName: text("runtime_tool_name").notNull(),
    sourceQuery: text("source_query"),
    activatedAt: integer("activated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("mcpSessionToolActivations_session_tool_uidx").on(
      table.organizationId,
      table.sessionId,
      table.surface,
      table.mcpToolIndexId
    ),
    index("mcpSessionToolActivations_session_idx").on(
      table.organizationId,
      table.sessionId,
      table.surface
    ),
    index("mcpSessionToolActivations_expiresAt_idx").on(table.expiresAt),
    foreignKey({
      columns: [table.organizationId, table.mcpToolIndexId],
      foreignColumns: [mcpToolIndex.organizationId, mcpToolIndex.id],
      name: "mcpSessionToolActivations_org_tool_fk",
    }).onDelete("cascade"),
  ]
);

export const contentTriggers = sqliteTable(
  "content_triggers",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull().default("Untitled Schedule"),
    sourceType: text("source_type").notNull(),
    sourceConfig: text("source_config", { mode: "json" }).notNull(),
    targets: text("targets", { mode: "json" }).notNull(),
    outputType: text("output_type").notNull(),
    outputConfig: text("output_config", { mode: "json" }),
    dedupeHash: text("dedupe_hash").notNull(),
    qstashScheduleId: text("qstash_schedule_id"),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    autoPublish: integer("auto_publish", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("contentTriggers_organizationId_idx").on(table.organizationId),
    uniqueIndex("contentTriggers_organization_dedupe_uidx").on(
      table.organizationId,
      table.dedupeHash
    ),
  ]
);

export const contentTriggerLookbackWindows = sqliteTable(
  "content_trigger_lookback_windows",
  {
    triggerId: text("trigger_id")
      .primaryKey()
      .references(() => contentTriggers.id, { onDelete: "cascade" }),
    window: lookbackWindowEnum("window").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  }
);

export const repositoryOutputs = sqliteTable(
  "repository_outputs",
  {
    id: text("id").primaryKey(),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => githubIntegrations.id, { onDelete: "cascade" }),
    outputType: text("output_type").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    config: text("config", { mode: "json" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("repositoryOutputs_repositoryId_idx").on(table.repositoryId),
    uniqueIndex("repositoryOutputs_repository_outputType_uidx").on(
      table.repositoryId,
      table.outputType
    ),
  ]
);

export const brandSettings = sqliteTable(
  "brand_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull().default("Default"),
    isDefault: integer("is_default", { mode: "boolean" })
      .notNull()
      .default(true),
    websiteUrl: text("website_url").notNull(),
    companyName: text("company_name"),
    companyDescription: text("company_description"),
    toneProfile: text("tone_profile"),
    customTone: text("custom_tone"),
    customInstructions: text("custom_instructions"),
    audience: text("audience"),
    language: text("language").default("English"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "brandSettings_toneProfile_check",
      sql`${table.toneProfile} IS NULL OR ${table.toneProfile} IN ('Conversational', 'Professional', 'Casual', 'Formal')`
    ),
    uniqueIndex("brandSettings_org_name_uidx").on(
      table.organizationId,
      table.name
    ),
    uniqueIndex("brandSettings_org_default_uidx")
      .on(table.organizationId)
      .where(sql`${table.isDefault} = true`),
    index("brandSettings_organizationId_idx").on(table.organizationId),
  ]
);

const referenceTypeEnum = (column: string) =>
  text(column).$type<
    "twitter_post" | "linkedin_post" | "blog_post" | "custom"
  >();
const referenceTypeEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("twitter_post" | "linkedin_post" | "blog_post" | "custom")[]
  >();

const applicablePlatformEnum = (column: string) =>
  text(column).$type<"all" | "twitter" | "linkedin" | "blog">();
const applicablePlatformEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("all" | "twitter" | "linkedin" | "blog")[]
  >();

const brandSitemapStatusEnum = (column: string) =>
  text(column).$type<"queued" | "crawling" | "ready" | "failed">();
const brandSitemapStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("queued" | "crawling" | "ready" | "failed")[]
  >();

const brandSitemapPageCategoryEnum = (column: string) =>
  text(column).$type<"crawled" | "redirect" | "queued" | "failed">();
const brandSitemapPageCategoryEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("crawled" | "redirect" | "queued" | "failed")[]
  >();

const brandGuidelineStatusEnum = (column: string) =>
  text(column).$type<"queued" | "generating" | "ready" | "failed">();
const brandGuidelineStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("queued" | "generating" | "ready" | "failed")[]
  >();

const brandGuidelineColorRoleEnum = (column: string) =>
  text(column).$type<
    | "primary"
    | "secondary"
    | "accent"
    | "background"
    | "foreground"
    | "neutral"
    | "custom"
  >();
const brandGuidelineColorRoleEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    (
      | "primary"
      | "secondary"
      | "accent"
      | "background"
      | "foreground"
      | "neutral"
      | "custom"
    )[]
  >();

const brandGuidelineFontRoleEnum = (column: string) =>
  text(column).$type<"heading" | "body" | "button" | "unknown">();
const brandGuidelineFontRoleEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("heading" | "body" | "button" | "unknown")[]
  >();

const brandGuidelineTokenTypeEnum = (column: string) =>
  text(column).$type<
    "spacing" | "radius" | "shadow" | "component" | "unknown"
  >();
const brandGuidelineTokenTypeEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("spacing" | "radius" | "shadow" | "component" | "unknown")[]
  >();

const brandGuidelineAssetKindEnum = (column: string) =>
  text(column).$type<"logo" | "wordmark">();
const brandGuidelineAssetKindEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<("logo" | "wordmark")[]>();

const brandGuidelineAssetVariantEnum = (column: string) =>
  text(column).$type<"light" | "dark">();
const brandGuidelineAssetVariantEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<("light" | "dark")[]>();

const brandGuidelineScreenshotKindEnum = (column: string) =>
  text(column).$type<"desktop_hero" | "desktop_full_page" | "mobile_hero">();
const brandGuidelineScreenshotKindEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("desktop_hero" | "desktop_full_page" | "mobile_hero")[]
  >();

export const brandReferences = sqliteTable(
  "brand_references",
  {
    id: text("id").primaryKey(),
    brandSettingsId: text("brand_settings_id")
      .notNull()
      .references(() => brandSettings.id, { onDelete: "cascade" }),
    type: referenceTypeEnum("type").notNull(),
    content: text("content").notNull(),
    sourceUrl: text("source_url"),
    sourceSnapshotKey: text("source_snapshot_key"),
    sourceContentHash: text("source_content_hash"),
    sourceCapturedAt: integer("source_captured_at", { mode: "timestamp_ms" }),
    metadata: text("metadata", { mode: "json" }),
    note: text("note"),
    supermemoryDocumentId: text("supermemory_document_id"),
    supermemoryMemoryId: text("supermemory_memory_id"),
    supermemorySyncedAt: integer("supermemory_synced_at", {
      mode: "timestamp_ms",
    }),
    supermemoryLastSyncError: text("supermemory_last_sync_error"),
    // Optimistic-concurrency token replacing the pg-only `xmin` system column.
    rowVersion: integer("row_version")
      .notNull()
      .default(0)
      .$onUpdate(() => sql`brand_references.row_version + 1`),
    applicableTo: applicablePlatformEnumArray("applicable_to")
      .default(sql`'["all"]'`)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandReferences_brandSettingsId_idx").on(table.brandSettingsId),
    index("brandReferences_brandSettingsId_sourceUrl_idx").on(
      table.brandSettingsId,
      table.sourceUrl
    ),
  ]
);

export const brandGuidelines = sqliteTable(
  "brand_guidelines",
  {
    id: text("id").primaryKey(),
    brandSettingsId: text("brand_settings_id")
      .notNull()
      .references(() => brandSettings.id, { onDelete: "cascade" }),
    status: brandGuidelineStatusEnum("status").default("queued").notNull(),
    contextDevMeta: text("context_dev_meta", { mode: "json" }),
    lastGeneratedAt: integer("last_generated_at", { mode: "timestamp_ms" }),
    lastGenerationError: text("last_generation_error"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("brandGuidelines_brandSettingsId_uidx").on(
      table.brandSettingsId
    ),
    index("brandGuidelines_status_idx").on(table.status),
  ]
);

export const brandGuidelineColors = sqliteTable(
  "brand_guideline_colors",
  {
    id: text("id").primaryKey(),
    guidelineId: text("guideline_id")
      .notNull()
      .references(() => brandGuidelines.id, { onDelete: "cascade" }),
    role: brandGuidelineColorRoleEnum("role").default("custom").notNull(),
    name: text("name"),
    lightValue: text("light_value").notNull(),
    darkValue: text("dark_value"),
    usage: text("usage"),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandGuidelineColors_guidelineId_idx").on(table.guidelineId),
    index("brandGuidelineColors_guideline_role_idx").on(
      table.guidelineId,
      table.role
    ),
  ]
);

export const brandGuidelineFonts = sqliteTable(
  "brand_guideline_fonts",
  {
    id: text("id").primaryKey(),
    guidelineId: text("guideline_id")
      .notNull()
      .references(() => brandGuidelines.id, { onDelete: "cascade" }),
    role: brandGuidelineFontRoleEnum("role").default("unknown").notNull(),
    family: text("family").notNull(),
    weight: text("weight"),
    size: text("size"),
    lineHeight: text("line_height"),
    source: text("source"),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandGuidelineFonts_guidelineId_idx").on(table.guidelineId),
    index("brandGuidelineFonts_guideline_role_idx").on(
      table.guidelineId,
      table.role
    ),
  ]
);

export const brandGuidelineTokens = sqliteTable(
  "brand_guideline_tokens",
  {
    id: text("id").primaryKey(),
    guidelineId: text("guideline_id")
      .notNull()
      .references(() => brandGuidelines.id, { onDelete: "cascade" }),
    type: brandGuidelineTokenTypeEnum("type").default("unknown").notNull(),
    name: text("name").notNull(),
    value: text("value").notNull(),
    source: text("source"),
    metadata: text("metadata", { mode: "json" }),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandGuidelineTokens_guidelineId_idx").on(table.guidelineId),
    index("brandGuidelineTokens_guideline_type_idx").on(
      table.guidelineId,
      table.type
    ),
  ]
);

export const brandGuidelineAssets = sqliteTable(
  "brand_guideline_assets",
  {
    id: text("id").primaryKey(),
    guidelineId: text("guideline_id")
      .notNull()
      .references(() => brandGuidelines.id, { onDelete: "cascade" }),
    kind: brandGuidelineAssetKindEnum("kind").notNull(),
    url: text("url").notNull(),
    storageKey: text("storage_key"),
    format: text("format"),
    mimeType: text("mime_type"),
    width: integer("width"),
    height: integer("height"),
    aspectRatio: real("aspect_ratio"),
    variant: brandGuidelineAssetVariantEnum("variant").notNull(),
    capturedAt: integer("captured_at", { mode: "timestamp_ms" }),
    metadata: text("metadata", { mode: "json" }),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandGuidelineAssets_guidelineId_idx").on(table.guidelineId),
    index("brandGuidelineAssets_guideline_kind_idx").on(
      table.guidelineId,
      table.kind
    ),
    uniqueIndex("brandGuidelineAssets_guideline_kind_variant_uidx").on(
      table.guidelineId,
      table.kind,
      table.variant
    ),
  ]
);

export const brandGuidelineScreenshots = sqliteTable(
  "brand_guideline_screenshots",
  {
    id: text("id").primaryKey(),
    guidelineId: text("guideline_id")
      .notNull()
      .references(() => brandGuidelines.id, { onDelete: "cascade" }),
    kind: brandGuidelineScreenshotKindEnum("kind").notNull(),
    url: text("url").notNull(),
    storageKey: text("storage_key"),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    format: text("format").notNull(),
    fullPage: integer("full_page", { mode: "boolean" })
      .default(false)
      .notNull(),
    capturedAt: integer("captured_at", { mode: "timestamp_ms" }),
    metadata: text("metadata", { mode: "json" }),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandGuidelineScreenshots_guidelineId_idx").on(table.guidelineId),
    uniqueIndex("brandGuidelineScreenshots_guideline_kind_uidx").on(
      table.guidelineId,
      table.kind
    ),
  ]
);

export const brandSitemaps = sqliteTable(
  "brand_sitemaps",
  {
    id: text("id").primaryKey(),
    brandSettingsId: text("brand_settings_id")
      .notNull()
      .references(() => brandSettings.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    url: text("url").notNull(),
    hostname: text("hostname").notNull(),
    status: brandSitemapStatusEnum("status").default("queued").notNull(),
    totalPages: integer("total_pages").default(0).notNull(),
    indexedPages: integer("indexed_pages").default(0).notNull(),
    failedPages: integer("failed_pages").default(0).notNull(),
    contextDevMeta: text("context_dev_meta", { mode: "json" }),
    lastCrawlStartedAt: integer("last_crawl_started_at", {
      mode: "timestamp_ms",
    }),
    lastCrawledAt: integer("last_crawled_at", { mode: "timestamp_ms" }),
    lastCrawlError: text("last_crawl_error"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandSitemaps_brandSettingsId_idx").on(table.brandSettingsId),
    uniqueIndex("brandSitemaps_brandSettings_url_uidx").on(
      table.brandSettingsId,
      table.url
    ),
  ]
);

export const brandSitemapPages = sqliteTable(
  "brand_sitemap_pages",
  {
    id: text("id").primaryKey(),
    sitemapId: text("sitemap_id")
      .notNull()
      .references(() => brandSitemaps.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    path: text("path").notNull(),
    title: text("title"),
    category: brandSitemapPageCategoryEnum("category").notNull(),
    statusCode: integer("status_code"),
    redirectTarget: text("redirect_target"),
    wordCount: integer("word_count"),
    textRatio: real("text_ratio"),
    internalLinks: integer("internal_links"),
    externalLinks: integer("external_links"),
    crawledAt: integer("crawled_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("brandSitemapPages_sitemapId_idx").on(table.sitemapId),
    index("brandSitemapPages_sitemap_category_idx").on(
      table.sitemapId,
      table.category
    ),
    index("brandSitemapPages_sitemap_category_wordCount_idx").on(
      table.sitemapId,
      table.category,
      sql`"word_count" DESC`
    ),
    uniqueIndex("brandSitemapPages_sitemap_url_uidx").on(
      table.sitemapId,
      table.url
    ),
  ]
);

export const connectedSocialAccounts = sqliteTable(
  "connected_social_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    username: text("username").notNull(),
    displayName: text("display_name").notNull(),
    profileImageUrl: text("profile_image_url"),
    verified: integer("verified", { mode: "boolean" }).default(false).notNull(),
    verifiedType: text("verified_type"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("connectedSocialAccounts_organizationId_idx").on(
      table.organizationId
    ),
    uniqueIndex("connectedSocialAccounts_org_provider_account_uidx").on(
      table.organizationId,
      table.provider,
      table.providerAccountId
    ),
  ]
);

export const trackedSocialAccounts = sqliteTable(
  "tracked_social_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    username: text("username").notNull(),
    displayName: text("display_name"),
    profileImageUrl: text("profile_image_url"),
    verified: integer("verified", { mode: "boolean" }).notNull().default(false),
    verifiedType: text("verified_type"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trackedSocialAccounts_organizationId_idx").on(table.organizationId),
    uniqueIndex("trackedSocialAccounts_org_provider_account_uidx").on(
      table.organizationId,
      table.provider,
      table.providerAccountId
    ),
  ]
);

export const organizationNotificationSettings = sqliteTable(
  "organization_notification_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    scheduledContentCreation: integer("scheduled_content_creation", {
      mode: "boolean",
    })
      .default(false)
      .notNull(),
    scheduledContentFailed: integer("scheduled_content_failed", {
      mode: "boolean",
    })
      .default(true)
      .notNull(),
    scheduledContentSkipped: integer("scheduled_content_skipped", {
      mode: "boolean",
    })
      .default(false)
      .notNull(),
    marketingEmails: integer("marketing_emails", { mode: "boolean" })
      .default(true)
      .notNull(),
    dailySummary: integer("daily_summary", { mode: "boolean" })
      .default(true)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("orgNotificationSettings_organizationId_uidx").on(
      table.organizationId
    ),
  ]
);

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    brandSettingsId: text("brand_settings_id")
      .notNull()
      .references(() => brandSettings.id),
    geoIngestTokenGeneration: integer("geo_ingest_token_generation")
      .notNull()
      .default(1),
    gscSiteUrl: text("gsc_site_url"),
    gscTopQueries: text("gsc_top_queries", { mode: "json" })
      .$type<GoogleSearchConsoleQuery[]>()
      .notNull()
      .default(sql`'[]'`),
    gscLastSyncedAt: integer("gsc_last_synced_at", { mode: "timestamp_ms" }),
    gscLastError: text("gsc_last_error"),
    isSample: integer("is_sample", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("projects_organizationId_idx").on(table.organizationId),
    uniqueIndex("projects_organizationId_sample_uidx")
      .on(table.organizationId)
      .where(sql`${table.isSample} = true`),
  ]
);

export const agentFeedback = sqliteTable(
  "agent_feedback",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    source: text("source", { enum: AGENT_FEEDBACK_SOURCES })
      .notNull()
      .default("api"),
    kind: text("kind", { enum: AGENT_FEEDBACK_KINDS })
      .notNull()
      .default("other"),
    sentiment: text("sentiment", { enum: AGENT_FEEDBACK_SENTIMENTS }),
    status: text("status", { enum: AGENT_FEEDBACK_STATUSES })
      .notNull()
      .default("new"),
    title: text("title"),
    message: text("message").notNull(),
    agentClient: text("agent_client"),
    agentModel: text("agent_model"),
    toolVersion: text("tool_version"),
    userAgent: text("user_agent"),
    contextUrl: text("context_url"),
    externalId: text("external_id"),
    idempotencyKey: text("idempotency_key"),
    metadata: text("metadata", { mode: "json" }).$type<AgentFeedbackMetadata>(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("agentFeedback_organizationId_createdAt_idx").on(
      table.organizationId,
      table.createdAt
    ),
    index("agentFeedback_organizationId_status_idx").on(
      table.organizationId,
      table.status
    ),
    index("agentFeedback_projectId_idx").on(table.projectId),
    uniqueIndex("agentFeedback_organizationId_idempotencyKey_uidx").on(
      table.organizationId,
      table.idempotencyKey
    ),
  ]
);

export const geoSettings = sqliteTable(
  "geo_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull(),
    aliases: text("aliases", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    competitors: text("competitors", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    conversionPaths: text("conversion_paths", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    domains: text("domains", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    languages: text("languages", { mode: "json" }).$type<string[]>(),
    engines: text("engines", { mode: "json" }).$type<string[]>(),
    enforceZdr: integer("enforce_zdr", { mode: "boolean" })
      .notNull()
      .default(true),
    trackWithoutSearch: integer("track_without_search", { mode: "boolean" })
      .notNull()
      .default(false),
    nonZdrApprovedEngines: text("non_zdr_approved_engines", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    pausedAutoPromptIds: text("paused_auto_prompt_ids", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    removedAutoPromptIds: text("removed_auto_prompt_ids", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    ignoredGapPromptIds: text("ignored_gap_prompt_ids", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    scanIntervalHours: integer("scan_interval_hours").notNull().default(24),
    sentimentAttemptedAt: integer("sentiment_attempted_at", {
      mode: "timestamp_ms",
    }),
    nextScanAt: integer("next_scan_at", { mode: "timestamp_ms" }),
    scanLeaseUntil: integer("scan_lease_until", { mode: "timestamp_ms" }),
    scanFirstFailedAt: integer("scan_first_failed_at", {
      mode: "timestamp_ms",
    }),
    scanStartedAt: integer("scan_started_at", { mode: "timestamp_ms" }),
    lastScanAt: integer("last_scan_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoSettings_organizationId_idx").on(table.organizationId),
    uniqueIndex("geoSettings_projectId_uidx").on(table.projectId),
  ]
);

export const geoPrompts = sqliteTable(
  "geo_prompts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    prompt: text("prompt").notNull(),
    title: text("title"),
    tags: text("tags", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoPrompts_organizationId_idx").on(table.organizationId),
    index("geoPrompts_projectId_idx").on(table.projectId),
    index("geoPrompts_projectId_createdAt_idx").on(
      table.projectId,
      sql`"created_at" DESC`
    ),
  ]
);

export const geoPromptSequences = sqliteTable(
  "geo_prompt_sequences",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    steps: text("steps", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoPromptSequences_organizationId_idx").on(table.organizationId),
    index("geoPromptSequences_projectId_idx").on(table.projectId),
  ]
);

export const geoPersonas = sqliteTable(
  "geo_personas",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    role: text("role").notNull(),
    company: text("company").notNull(),
    summary: text("summary").notNull(),
    searchStyle: text("search_style").notNull(),
    profile: text("profile", { mode: "json" })
      .$type<GeoPersonaProfile>()
      .notNull(),
    conversationPrompts: text("conversation_prompts", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoPersonas_organizationId_idx").on(table.organizationId),
    index("geoPersonas_projectId_idx").on(table.projectId),
  ]
);

export const geoPersonaMemories = sqliteTable(
  "geo_persona_memories",
  {
    id: text("id").primaryKey(),
    personaId: text("persona_id")
      .notNull()
      .references(() => geoPersonas.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: GEO_PERSONA_MEMORY_KINDS }).notNull(),
    content: text("content").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("geoPersonaMemories_personaId_idx").on(table.personaId),
    index("geoPersonaMemories_projectId_idx").on(table.projectId),
  ]
);

export const geoCompetitors = sqliteTable(
  "geo_competitors",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    domain: text("domain"),
    synonyms: text("synonyms", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    kind: text("kind", { enum: ["direct", "indirect"] })
      .notNull()
      .default("direct"),
    color: text("color"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoCompetitors_organizationId_idx").on(table.organizationId),
    index("geoCompetitors_projectId_idx").on(table.projectId),
    uniqueIndex("geoCompetitors_projectId_name_uidx").on(
      table.projectId,
      table.name
    ),
  ]
);

export const geoShelfSources = sqliteTable(
  "geo_shelf_sources",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    domain: text("domain").notNull(),
    title: text("title"),
    kind: text("kind", {
      enum: [
        "listicle",
        "review_site",
        "community",
        "news",
        "docs",
        "video",
        "other",
      ],
    }).notNull(),
    ownership: text("ownership", {
      enum: ["third_party", "own", "competitor"],
    }).notNull(),
    origin: text("origin", { enum: ["scan", "manual"] }).notNull(),
    fetchStatus: text("fetch_status", {
      enum: ["pending", "ok", "blocked", "failed"],
    }).notNull(),
    lastFetchedAt: integer("last_fetched_at", { mode: "timestamp_ms" }),
    citations: text("citations", { mode: "json" }).notNull(),
    placements: text("placements", { mode: "json" }).notNull(),
    opportunity: text("opportunity", { mode: "json" }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoShelfSources_organizationId_idx").on(table.organizationId),
    index("geoShelfSources_projectId_updatedAt_idx").on(
      table.projectId,
      table.updatedAt
    ),
    uniqueIndex("geoShelfSources_projectId_url_uidx").on(
      table.projectId,
      table.url
    ),
  ]
);

export const geoScans = sqliteTable(
  "geo_scans",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "completed", "failed"] })
      .notNull()
      .default("running"),
    plan: text("plan", { mode: "json" }).$type<GeoScanPlanSnapshot>(),
    planSummary: text("plan_summary", {
      mode: "json",
    }).$type<GeoScanPlanSummary>(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    failedStage: text("failed_stage", {
      enum: ["handoff", "execution", "stale"],
    }),
    retryable: integer("retryable", { mode: "boolean" }),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    runId: text("run_id"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    reasoningTokens: integer("reasoning_tokens"),
    totalUsd: real("total_usd"),
    checksTotal: integer("checks_total"),
    checksFailed: integer("checks_failed"),
    mentions: integer("mentions"),
    durationMs: integer("duration_ms"),
    usageByRole: text("usage_by_role", {
      mode: "json",
    }).$type<GeoScanUsageByRole>(),
  },
  (table) => [
    index("geoScans_organizationId_idx").on(table.organizationId),
    index("geoScans_projectId_startedAt_idx").on(
      table.projectId,
      table.startedAt
    ),
  ]
);

export const geoMentionChecks = sqliteTable(
  "geo_mention_checks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    scanId: text("scan_id")
      .notNull()
      .references(() => geoScans.id, { onDelete: "cascade" }),
    engine: text("engine").notNull(),
    promptId: text("prompt_id").notNull(),
    sequenceId: text("sequence_id"),
    personaId: text("persona_id").references(() => geoPersonas.id, {
      onDelete: "cascade",
    }),
    personaSnapshot: text("persona_snapshot", {
      mode: "json",
    }).$type<GeoPersonaSnapshot>(),
    turn: integer("turn").notNull().default(0),
    prompt: text("prompt").notNull(),
    answer: text("answer").notNull(),
    mentioned: integer("mentioned", { mode: "boolean" }).notNull(),
    ownedSourceCited: integer("owned_source_cited", { mode: "boolean" })
      .notNull()
      .default(false),
    position: integer("position"),
    sentiment: text("sentiment"),
    competitors: text("competitors", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    excerpt: text("excerpt").notNull().default(""),
    grounding: text("grounding", { mode: "json" })
      .$type<GeoCheckGrounding>()
      .notNull()
      .default(sql`'{"queries":[],"sources":[]}'`),
    language: text("language").notNull().default("English"),
    sources: text("sources", { mode: "json" })
      .$type<{ url: string; title: string | null }[]>()
      .notNull()
      .default(sql`'[]'`),
    finishReason: text("finish_reason"),
    promptTokens: integer("prompt_tokens"),
    outputTokens: integer("output_tokens"),
    reasoningTokens: integer("reasoning_tokens"),
    zdrEnforced: integer("zdr_enforced", { mode: "boolean" }),
    durationMs: integer("duration_ms"),
    costUsd: real("cost_usd"),
    judgeTokens: integer("judge_tokens"),
    capturedAt: integer("captured_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "geoMentionChecks_personaSnapshot_check",
      sql`${table.personaId} IS NULL OR ${table.personaSnapshot} IS NOT NULL`
    ),
    index("geoMentionChecks_organizationId_capturedAt_idx").on(
      table.organizationId,
      table.capturedAt
    ),
    index("geoMentionChecks_projectId_capturedAt_idx").on(
      table.projectId,
      table.capturedAt
    ),
    index("geoMentionChecks_projectEnginePrompt_idx").on(
      table.projectId,
      table.engine,
      table.promptId,
      table.capturedAt
    ),
    index("geoMentionChecks_project_captured_cover_idx").on(
      table.projectId,
      table.capturedAt,
      table.organizationId,
      table.language,
      table.engine,
      table.promptId,
      table.mentioned,
      table.ownedSourceCited,
      table.position,
      table.sentiment,
      table.sequenceId
    ),
    index("geoMentionChecks_project_prompt_engine_captured_idx").on(
      table.projectId,
      table.promptId,
      table.engine,
      sql`"captured_at" DESC`
    ),

    index("geoMentionChecks_sequence_turn_engine_captured_idx")
      .on(table.sequenceId, table.turn, table.engine, sql`"captured_at" DESC`)
      .where(sql`${table.sequenceId} IS NOT NULL`),
    index("geoMentionChecks_scanId_idx").on(table.scanId),
    index("geoMentionChecks_personaId_capturedAt_idx").on(
      table.personaId,
      table.capturedAt
    ),
    uniqueIndex("geoMentionChecks_scanEnginePromptTurnLanguage_uidx").on(
      table.scanId,
      table.engine,
      table.promptId,
      table.turn,
      table.language
    ),
  ]
);

export const geoScanEvents = sqliteTable(
  "geo_scan_events",
  {
    id: text("id").primaryKey(),
    scanId: text("scan_id")
      .notNull()
      .references(() => geoScans.id, { onDelete: "cascade" }),
    runId: text("run_id").notNull(),
    step: text("step", { enum: GEO_SCAN_EVENT_STEPS }).notNull(),
    status: text("status", { enum: GEO_SCAN_EVENT_STATUSES }).notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    durationMs: integer("duration_ms").notNull(),
    engine: text("engine"),
    taskKey: text("task_key"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    usage: text("usage", { mode: "json" }).$type<GeoScanUsageByRole | null>(),
  },
  (table) => [
    index("geoScanEvents_scanId_startedAt_idx").on(
      table.scanId,
      table.startedAt
    ),
  ]
);

export const geoAgentReadinessReports = sqliteTable(
  "geo_agent_readiness_reports",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    targetUrl: text("target_url").notNull(),
    status: text("status", { enum: ["running", "completed", "failed"] })
      .notNull()
      .default("running"),
    score: real("score"),
    scoreLabel: text("score_label"),
    scoreBreakdown: text("score_breakdown", { mode: "json" })
      .$type<AgentReadinessScoreBreakdown | null>()
      .default(null),
    issues: text("issues", { mode: "json" })
      .$type<AgentReadinessIssue[]>()
      .notNull()
      .default(sql`'[]'`),
    eligibleChecks: integer("eligible_checks"),
    reportUrl: text("report_url"),
    errorMessage: text("error_message"),
    scannedAt: integer("scanned_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoAgentReadinessReports_organizationId_idx").on(
      table.organizationId
    ),
    index("geoAgentReadinessReports_projectId_createdAt_idx").on(
      table.projectId,
      table.createdAt
    ),
    uniqueIndex("geoAgentReadinessReports_projectId_running_uidx")
      .on(table.projectId)
      .where(sql`${table.status} = 'running'`),
  ]
);

export const googleSearchConsoleIntegrations = sqliteTable(
  "google_search_console_integrations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    googleAccountEmail: text("google_account_email"),
    encryptedAccessToken: text("encrypted_access_token").notNull(),
    encryptedRefreshToken: text("encrypted_refresh_token").notNull(),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }).notNull(),
    siteUrl: text("site_url"),
    status: text("status", { enum: ["active", "reauth_required"] })
      .notNull()
      .default("active"),
    qstashScheduleId: text("qstash_schedule_id"),
    disconnectingAt: integer("disconnecting_at", { mode: "timestamp_ms" }),
    lastSyncedAt: integer("last_synced_at", { mode: "timestamp_ms" }),
    lastError: text("last_error"),
    topQueries: text("top_queries", { mode: "json" })
      .$type<GoogleSearchConsoleQuery[]>()
      .notNull()
      .default(sql`'[]'`),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("googleSearchConsoleIntegrations_organizationId_uidx").on(
      table.organizationId
    ),
    index("googleSearchConsoleIntegrations_createdByUserId_idx").on(
      table.createdByUserId
    ),
  ]
);

export const geoPromptSuggestions = sqliteTable(
  "geo_prompt_suggestions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "cascade",
    }),
    prompt: text("prompt").notNull(),
    title: text("title"),
    source: text("source", { enum: ["search_console"] })
      .notNull()
      .default("search_console"),
    sourceKeywords: text("source_keywords", { mode: "json" })
      .$type<
        {
          query: string;
          clicks: number;
          impressions: number;
          position: number;
        }[]
      >()
      .notNull()
      .default(sql`'[]'`),
    status: text("status", { enum: ["pending", "accepted", "dismissed"] })
      .notNull()
      .default("pending"),
    acceptedPromptId: text("accepted_prompt_id").references(
      () => geoPrompts.id,
      { onDelete: "set null" }
    ),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoPromptSuggestions_organizationId_status_idx").on(
      table.organizationId,
      table.status
    ),
    index("geoPromptSuggestions_projectId_status_idx").on(
      table.projectId,
      table.status
    ),
    uniqueIndex("geoPromptSuggestions_projectId_prompt_uidx").on(
      table.projectId,
      table.prompt
    ),
  ]
);

export const geoContentBriefs = sqliteTable(
  "geo_content_briefs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    brandSettingsId: text("brand_settings_id")
      .notNull()
      .references(() => brandSettings.id, { onDelete: "restrict" }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    topic: text("topic").notNull(),
    brief: text("brief", { mode: "json" })
      .$type<GeoContentBriefJson>()
      .notNull(),
    status: text("status", { enum: GEO_CONTENT_BRIEF_STATUSES })
      .notNull()
      .default("draft"),
    autoApproved: integer("auto_approved", { mode: "boolean" })
      .notNull()
      .default(false),
    runId: text("run_id"),
    collectionId: text("collection_id").references(() => postCollections.id, {
      onDelete: "set null",
    }),
    postId: text("post_id").references(() => posts.id, {
      onDelete: "set null",
    }),
    humanized: integer("humanized", { mode: "boolean" })
      .notNull()
      .default(false),
    sourceKind: text("source_kind", { enum: GEO_WRITER_SOURCE_KINDS })
      .notNull()
      .default("manual"),
    sourceId: text("source_id"),
    error: text("error"),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    rescanScanId: text("rescan_scan_id"),
    rescanRequestedAt: integer("rescan_requested_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoContentBriefs_organizationId_createdAt_idx").on(
      table.organizationId,
      table.createdAt
    ),
    index("geoContentBriefs_projectId_status_idx").on(
      table.projectId,
      table.status
    ),
    index("geoContentBriefs_project_source_updated_idx").on(
      table.projectId,
      table.sourceKind,
      table.sourceId,
      sql`"updated_at" DESC`
    ),
    uniqueIndex("geoContentBriefs_open_source_uidx")
      .on(table.projectId, table.sourceKind, table.sourceId)
      .where(
        sql`${table.sourceKind} <> 'manual' AND ${table.sourceId} IS NOT NULL AND ${table.status} IN ('draft', 'approved', 'writing', 'failed')`
      ),
  ]
);

export const socialExperiments = sqliteTable(
  "social_experiments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    hypothesis: text("hypothesis"),
    provider: text("provider").notNull(),
    variantAPostId: text("variant_a_post_id").notNull(),
    variantBPostId: text("variant_b_post_id").notNull(),
    metric: text("metric").notNull(),
    status: text("status").notNull().default("running"),
    winner: text("winner"),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("socialExperiments_organizationId_idx").on(table.organizationId),
  ]
);

export const postCollections = sqliteTable(
  "post_collections",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    source: postCollectionSourceEnum("source").notNull(),
    sourceId: text("source_id"),
    name: text("name").notNull(),
    nameSource: postCollectionNameSourceEnum("name_source")
      .default("generated")
      .notNull(),
    contentTypes: text("content_types", { mode: "json" })
      .default(sql`'[]'`)
      .notNull(),
    sourceMetadata: text("source_metadata", { mode: "json" }),
    expectedPostCount: integer("expected_post_count"),
    completedPostCount: integer("completed_post_count").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("post_collections_org_created_at_idx").on(
      table.organizationId,
      table.createdAt,
      table.id
    ),
    index("post_collections_source_idx").on(
      table.organizationId,
      table.source,
      table.sourceId
    ),
    index("post_collections_org_project_idx").on(
      table.projectId,
      table.organizationId
    ),
    uniqueIndex("post_collections_chat_source_uidx")
      .on(table.organizationId, table.source, table.sourceId)
      .where(sql`${table.source} = 'chat' AND ${table.sourceId} IS NOT NULL`),
  ]
);

export const posts = sqliteTable(
  "posts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    collectionId: text("collection_id")
      .notNull()
      .references(() => postCollections.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    slug: text("slug"),
    content: text("content").notNull(),
    htmlUrl: text("html_url"),
    markdown: text("markdown"),
    recommendations: text("recommendations"),
    contentType: text("content_type").notNull(),
    contentSubtype: text("content_subtype", { enum: BLOG_POST_SUBTYPES }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    sourceMetadata: text("source_metadata", { mode: "json" }),
    githubPublish: text("github_publish", {
      mode: "json",
    }).$type<PostGitHubPublish | null>(),
    status: postStatusEnum("status").default("draft").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("posts_org_slug_uidx")
      .on(table.organizationId, table.slug)
      .where(sql`${table.slug} IS NOT NULL`),
    index("posts_org_createdAt_id_idx").on(
      table.organizationId,
      table.createdAt,
      table.id
    ),
    index("posts_collection_id_idx").on(table.collectionId),
    index("posts_org_createdAt_status_idx").on(
      table.organizationId,
      table.createdAt,
      table.status
    ),
    index("posts_org_published_createdAt_idx")
      .on(table.organizationId, table.createdAt)
      .where(sql`${table.status} = 'published'`),
    index("posts_org_content_type_updated_at_idx").on(
      table.organizationId,
      table.contentType,
      sql`"updated_at" DESC`
    ),
  ]
);

export const contentPublications = sqliteTable(
  "content_publications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    postId: text("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => githubIntegrations.id, { onDelete: "cascade" }),
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    path: text("path").notNull(),
    branch: text("branch").notNull(),
    pullRequestNumber: integer("pull_request_number").notNull(),
    pullRequestUrl: text("pull_request_url").notNull(),
    headSha: text("head_sha"),
    status: text("status", { enum: CONTENT_PUBLICATION_STATUSES })
      .notNull()
      .default("open"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("contentPublications_organizationId_idx").on(table.organizationId),
    index("contentPublications_postId_idx").on(table.postId),
    uniqueIndex("contentPublications_repository_pullRequest_uidx").on(
      table.repositoryId,
      table.pullRequestNumber
    ),
    uniqueIndex("contentPublications_open_post_uidx")
      .on(table.postId)
      .where(sql`${table.status} = 'open'`),
    index("contentPublications_org_owner_repo_pr_idx").on(
      table.organizationId,
      table.owner,
      table.repo,
      table.pullRequestNumber
    ),
  ]
);

export const skills = sqliteTable(
  "skills",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    content: text("content").notNull(),
    isSystem: integer("is_system", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("skills_organizationId_idx").on(table.organizationId),
    uniqueIndex("skills_org_name_uidx").on(table.organizationId, table.name),
  ]
);

export const geoProspectReports = sqliteTable(
  "geo_prospect_reports",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    shareToken: text("share_token").notNull(),
    status: text("status", { enum: GEO_PROSPECT_REPORT_STATUSES })
      .notNull()
      .default("draft"),
    companyName: text("company_name").notNull().default(""),
    companyDomain: text("company_domain").notNull().default(""),
    visibilityScore: integer("visibility_score"),
    modelCount: integer("model_count").notNull().default(0),
    promptCount: integer("prompt_count").notNull().default(0),
    report: text("report", { mode: "json" })
      .$type<GeoProspectReportJson>()
      .notNull(),
    lastScannedAt: integer("last_scanned_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("geoProspectReports_organizationId_idx").on(table.organizationId),
    uniqueIndex("geoProspectReports_shareToken_uidx").on(table.shareToken),
  ]
);

const onboardingSuggestionTypeEnum = (column: string) =>
  text(column).$type<"schedule_automation" | "event_automation">();
const onboardingSuggestionTypeEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("schedule_automation" | "event_automation")[]
  >();

export const onboardingSuggestions = sqliteTable(
  "onboarding_suggestions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    type: onboardingSuggestionTypeEnum("type").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    data: text("data", { mode: "json" }),
    dismissed: integer("dismissed", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("onboardingSuggestions_org_type_idx").on(
      table.organizationId,
      table.type
    ),
  ]
);

const autonomyMandateStatusEnum = (column: string) =>
  text(column).$type<"active" | "paused" | "revoked">();
const autonomyMandateStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<("active" | "paused" | "revoked")[]>();

export const autonomyMandates = sqliteTable(
  "autonomy_mandates",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    objective: text("objective").notNull(),
    policy: text("policy", { mode: "json" }).notNull(),
    status: autonomyMandateStatusEnum("status").default("active").notNull(),
    version: integer("version").default(1).notNull(),
    qstashScheduleId: text("qstash_schedule_id"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    pausedAt: integer("paused_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyMandates_organizationId_idx").on(table.organizationId),
    uniqueIndex("autonomyMandates_organizationId_name_uidx").on(
      table.organizationId,
      table.name
    ),
  ]
);

const autonomySignalStatusEnum = (column: string) =>
  text(column).$type<"pending" | "coalesced" | "processed" | "discarded">();
const autonomySignalStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("pending" | "coalesced" | "processed" | "discarded")[]
  >();

export const autonomySignals = sqliteTable(
  "autonomy_signals",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    sourceEventId: text("source_event_id"),
    kind: text("kind").notNull(),
    payload: text("payload", { mode: "json" }).notNull(),
    dedupeHash: text("dedupe_hash").notNull(),
    status: autonomySignalStatusEnum("status").default("pending").notNull(),
    coalescedIntoSignalId: text("coalesced_into_signal_id"),
    occurredAt: integer("occurred_at", { mode: "timestamp_ms" }).notNull(),
    processedAt: integer("processed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomySignals_organizationId_idx").on(table.organizationId),
    uniqueIndex("autonomySignals_organizationId_dedupeHash_uidx").on(
      table.organizationId,
      table.dedupeHash
    ),
    index("autonomySignals_organizationId_status_occurredAt_idx").on(
      table.organizationId,
      table.status,
      table.occurredAt
    ),
    foreignKey({
      columns: [table.coalescedIntoSignalId],
      foreignColumns: [table.id],
      name: "autonomySignals_coalescedIntoSignalId_fk",
    }).onDelete("set null"),
  ]
);

const autonomyGoalStatusEnum = (column: string) =>
  text(column).$type<
    "open" | "in_progress" | "blocked" | "completed" | "abandoned"
  >();
const autonomyGoalStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("open" | "in_progress" | "blocked" | "completed" | "abandoned")[]
  >();

export const autonomyGoals = sqliteTable(
  "autonomy_goals",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    mandateId: text("mandate_id")
      .notNull()
      .references(() => autonomyMandates.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary"),
    status: autonomyGoalStatusEnum("status").default("open").notNull(),
    priority: integer("priority").default(0).notNull(),
    originSignalIds: text("origin_signal_ids", { mode: "json" })
      .default(sql`'[]'`)
      .notNull(),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyGoals_organizationId_idx").on(table.organizationId),
    index("autonomyGoals_mandateId_idx").on(table.mandateId),
    index("autonomyGoals_organizationId_status_idx").on(
      table.organizationId,
      table.status
    ),
  ]
);

const autonomyRunTriggerEnum = (column: string) =>
  text(column).$type<"signal" | "wake" | "manual" | "repair">();
const autonomyRunTriggerEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("signal" | "wake" | "manual" | "repair")[]
  >();

const autonomyRunStatusEnum = (column: string) =>
  text(column).$type<
    "planning" | "executing" | "completed" | "failed" | "canceled"
  >();
const autonomyRunStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("planning" | "executing" | "completed" | "failed" | "canceled")[]
  >();

export const autonomyRuns = sqliteTable(
  "autonomy_runs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    mandateId: text("mandate_id")
      .notNull()
      .references(() => autonomyMandates.id, { onDelete: "cascade" }),
    mandateVersion: integer("mandate_version").notNull(),
    goalId: text("goal_id").references(() => autonomyGoals.id, {
      onDelete: "set null",
    }),
    trigger: autonomyRunTriggerEnum("trigger").notNull(),
    plannerInputHash: text("planner_input_hash"),
    plannerOutput: text("planner_output", { mode: "json" }),
    status: autonomyRunStatusEnum("status").default("planning").notNull(),
    costCents: integer("cost_cents").default(0).notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyRuns_organizationId_idx").on(table.organizationId),
    index("autonomyRuns_mandateId_idx").on(table.mandateId),
    index("autonomyRuns_goalId_idx").on(table.goalId),
    index("autonomyRuns_organizationId_status_idx").on(
      table.organizationId,
      table.status
    ),
  ]
);

const autonomyTaskStatusEnum = (column: string) =>
  text(column).$type<
    | "pending"
    | "ready"
    | "running"
    | "waiting"
    | "completed"
    | "failed"
    | "canceled"
  >();
const autonomyTaskStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    (
      | "pending"
      | "ready"
      | "running"
      | "waiting"
      | "completed"
      | "failed"
      | "canceled"
    )[]
  >();

export const autonomyTasks = sqliteTable(
  "autonomy_tasks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    goalId: text("goal_id")
      .notNull()
      .references(() => autonomyGoals.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => autonomyRuns.id, {
      onDelete: "set null",
    }),
    capabilityName: text("capability_name").notNull(),
    capabilityVersion: integer("capability_version").default(1).notNull(),
    params: text("params", { mode: "json" }).notNull(),
    dependsOnTaskIds: text("depends_on_task_ids", { mode: "json" })
      .default(sql`'[]'`)
      .notNull(),
    status: autonomyTaskStatusEnum("status").default("pending").notNull(),
    attempt: integer("attempt").default(0).notNull(),
    waitUntil: integer("wait_until", { mode: "timestamp_ms" }),
    result: text("result", { mode: "json" }),
    errorMessage: text("error_message"),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyTasks_organizationId_idx").on(table.organizationId),
    index("autonomyTasks_goalId_idx").on(table.goalId),
    index("autonomyTasks_runId_idx").on(table.runId),
    index("autonomyTasks_organizationId_status_waitUntil_idx").on(
      table.organizationId,
      table.status,
      table.waitUntil
    ),
  ]
);

const autonomyActionStatusEnum = (column: string) =>
  text(column).$type<
    | "pending"
    | "executing"
    | "succeeded"
    | "failed"
    | "unknown"
    | "compensated"
    | "canceled"
  >();
const autonomyActionStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    (
      | "pending"
      | "executing"
      | "succeeded"
      | "failed"
      | "unknown"
      | "compensated"
      | "canceled"
    )[]
  >();

export const autonomyActions = sqliteTable(
  "autonomy_actions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => autonomyRuns.id, { onDelete: "cascade" }),
    taskId: text("task_id").references(() => autonomyTasks.id, {
      onDelete: "set null",
    }),
    capabilityName: text("capability_name").notNull(),
    capabilityVersion: integer("capability_version").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: autonomyActionStatusEnum("status").default("pending").notNull(),
    externalRef: text("external_ref", { mode: "json" }),
    error: text("error", { mode: "json" }),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyActions_organizationId_idx").on(table.organizationId),
    index("autonomyActions_runId_idx").on(table.runId),
    uniqueIndex("autonomyActions_org_capability_idempotency_uidx").on(
      table.organizationId,
      table.capabilityName,
      table.idempotencyKey
    ),
    index("autonomyActions_organizationId_status_idx").on(
      table.organizationId,
      table.status
    ),
  ]
);

export const autonomyCheckpoints = sqliteTable(
  "autonomy_checkpoints",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => autonomyRuns.id, { onDelete: "cascade" }),
    taskId: text("task_id").references(() => autonomyTasks.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    state: text("state", { mode: "json" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("autonomyCheckpoints_organizationId_idx").on(table.organizationId),
    index("autonomyCheckpoints_runId_idx").on(table.runId),
  ]
);

const autonomyOutboxStatusEnum = (column: string) =>
  text(column).$type<
    "pending" | "attempting" | "delivered" | "failed" | "canceled"
  >();
const autonomyOutboxStatusEnumArray = (column: string) =>
  text(column, { mode: "json" }).$type<
    ("pending" | "attempting" | "delivered" | "failed" | "canceled")[]
  >();

export const autonomyOutbox = sqliteTable(
  "autonomy_outbox",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => autonomyRuns.id, {
      onDelete: "set null",
    }),
    destination: text("destination").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    payload: text("payload", { mode: "json" }).notNull(),
    status: autonomyOutboxStatusEnum("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    lastError: text("last_error"),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyOutbox_organizationId_idx").on(table.organizationId),
    uniqueIndex("autonomyOutbox_org_destination_dedupeKey_uidx").on(
      table.organizationId,
      table.destination,
      table.dedupeKey
    ),
    index("autonomyOutbox_status_nextAttemptAt_idx").on(
      table.status,
      table.nextAttemptAt
    ),
  ]
);

export const autonomyClaims = sqliteTable(
  "autonomy_claims",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    scope: text("scope").notNull(),
    claimKey: text("claim_key").notNull(),
    ownerToken: text("owner_token").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("autonomyClaims_scope_claimKey_uidx").on(
      table.scope,
      table.claimKey
    ),
    index("autonomyClaims_expiresAt_idx").on(table.expiresAt),
  ]
);

export const autonomyControllerLeases = sqliteTable(
  "autonomy_controller_leases",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerToken: text("owner_token").notNull(),
    fencingToken: integer("fencing_token").default(0).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("autonomyControllerLeases_organizationId_idx").on(
      table.organizationId
    ),
  ]
);

export interface PostSourceMetadata {
  triggerId?: string;
  triggerSourceType?: string;
  repositories?: { owner: string; repo: string }[];
  linearIntegrations?: Array<{ integrationId: string }>;
  lookbackWindow?: string;
  lookbackRange?: { start: string; end: string };
  eventType?: string;
  eventAction?: string;
  brandVoiceName?: string;
  brandVoiceId?: string;
  selectedCommitShas?: string[];
  selectedPullRequests?: Array<{ repositoryId: string; number: number }>;
  selectedReleases?: Array<{ repositoryId: string; tagName: string }>;
  selectedLinearIssues?: Array<{ integrationId: string; issueId: string }>;
  type?: "generated_image";
  chatId?: string | null;
  integrationId?: string;
  branch?: string;
  mode?: string;
  prompt?: string | null;
  prNumber?: number | null;
  commitSha?: string | null;
  sourcePostId?: string | null;
  briefId?: string;
  projectId?: string;
  geoSourceKind?: string;
  geoSourceId?: string | null;
  geoBaseline?: {
    sourcePromptId: string;
    mentionedEngines: number;
    totalEngines: number;
    capturedAt: string | null;
  } | null;
  sandbox?: {
    boxId?: string;
    snapshotId?: string;
    snapshotName?: string;
    snapshotSizeBytes?: number;
    snapshotCreatedAt?: string;
  } | null;
  usage?: unknown;
}

export const usersRelations = relations(users, ({ many }) => ({
  socialConnections: many(socialConnections),
  members: many(members),
  githubIntegrations: many(githubIntegrations),
  githubAppInstallations: many(githubAppInstallations),
  linearIntegrations: many(linearIntegrations),
  slackIntegrations: many(slackIntegrations),
  granolaIntegrations: many(granolaIntegrations),
  mcpServerIntegrations: many(mcpServerIntegrations),
  chatAttachments: many(chatAttachments),
}));

export const chatSessionsRelations = relations(chatSessions, ({ one }) => ({
  organization: one(organizations, {
    fields: [chatSessions.organizationId],
    references: [organizations.id],
  }),
  content: one(posts, {
    fields: [chatSessions.contentId],
    references: [posts.id],
  }),
}));

export const chatAttachmentsRelations = relations(
  chatAttachments,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [chatAttachments.organizationId],
      references: [organizations.id],
    }),
    user: one(users, {
      fields: [chatAttachments.userId],
      references: [users.id],
    }),
  })
);

export const socialConnectionsRelations = relations(
  socialConnections,
  ({ one }) => ({
    users: one(users, {
      fields: [socialConnections.userId],
      references: [users.id],
    }),
  })
);

export const organizationsRelations = relations(
  organizations,
  ({ many, one }) => ({
    members: many(members),
    githubIntegrations: many(githubIntegrations),
    githubAppInstallations: many(githubAppInstallations),
    linearIntegrations: many(linearIntegrations),
    slackIntegrations: many(slackIntegrations),
    granolaIntegrations: many(granolaIntegrations),
    mcpServerIntegrations: many(mcpServerIntegrations),
    mcpToolIndex: many(mcpToolIndex),
    mcpSessionToolActivations: many(mcpSessionToolActivations),
    brandSettings: many(brandSettings),
    notificationSettings: one(organizationNotificationSettings),
    projects: many(projects),
    agentFeedback: many(agentFeedback),
    geoSettings: many(geoSettings),
    geoPrompts: many(geoPrompts),
    geoPromptSuggestions: many(geoPromptSuggestions),
    googleSearchConsoleIntegration: one(googleSearchConsoleIntegrations),
    geoPromptSequences: many(geoPromptSequences),
    geoCompetitors: many(geoCompetitors),
    geoShelfSources: many(geoShelfSources),
    geoScans: many(geoScans),
    geoMentionChecks: many(geoMentionChecks),
    geoPersonas: many(geoPersonas),
    geoPersonaMemories: many(geoPersonaMemories),
    connectedSocialAccounts: many(connectedSocialAccounts),
    postCollections: many(postCollections),
    posts: many(posts),
    contentPublications: many(contentPublications),
    skills: many(skills),
    geoProspectReports: many(geoProspectReports),
    chatSessions: many(chatSessions),
    chatAttachments: many(chatAttachments),
    onboardingSuggestions: many(onboardingSuggestions),
    autonomyMandates: many(autonomyMandates),
    autonomySignals: many(autonomySignals),
    autonomyGoals: many(autonomyGoals),
    autonomyRuns: many(autonomyRuns),
    autonomyTasks: many(autonomyTasks),
    autonomyActions: many(autonomyActions),
    autonomyCheckpoints: many(autonomyCheckpoints),
    autonomyOutbox: many(autonomyOutbox),
    autonomyClaims: many(autonomyClaims),
    autonomyControllerLeases: many(autonomyControllerLeases),
  })
);

export const onboardingSuggestionsRelations = relations(
  onboardingSuggestions,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [onboardingSuggestions.organizationId],
      references: [organizations.id],
    }),
  })
);

export const membersRelations = relations(members, ({ one }) => ({
  organizations: one(organizations, {
    fields: [members.organizationId],
    references: [organizations.id],
  }),
  users: one(users, {
    fields: [members.userId],
    references: [users.id],
  }),
}));

export const githubIntegrationsRelations = relations(
  githubIntegrations,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [githubIntegrations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [githubIntegrations.createdByUserId],
      references: [users.id],
    }),
    outputs: many(repositoryOutputs),
    contentPublications: many(contentPublications),
  })
);

export const githubAppInstallationsRelations = relations(
  githubAppInstallations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [githubAppInstallations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [githubAppInstallations.createdByUserId],
      references: [users.id],
    }),
  })
);

export const linearIntegrationsRelations = relations(
  linearIntegrations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [linearIntegrations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [linearIntegrations.createdByUserId],
      references: [users.id],
    }),
  })
);

export const slackIntegrationsRelations = relations(
  slackIntegrations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [slackIntegrations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [slackIntegrations.createdByUserId],
      references: [users.id],
    }),
  })
);

export const granolaIntegrationsRelations = relations(
  granolaIntegrations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [granolaIntegrations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [granolaIntegrations.createdByUserId],
      references: [users.id],
    }),
  })
);

export const mcpServerIntegrationsRelations = relations(
  mcpServerIntegrations,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [mcpServerIntegrations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [mcpServerIntegrations.createdByUserId],
      references: [users.id],
    }),
    oauthCredential: one(mcpOAuthCredentials, {
      fields: [mcpServerIntegrations.id],
      references: [mcpOAuthCredentials.serverIntegrationId],
    }),
    tools: many(mcpToolIndex),
  })
);

export const mcpOAuthCredentialsRelations = relations(
  mcpOAuthCredentials,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [mcpOAuthCredentials.organizationId],
      references: [organizations.id],
    }),
    connectedByUser: one(users, {
      fields: [mcpOAuthCredentials.connectedByUserId],
      references: [users.id],
    }),
    serverIntegration: one(mcpServerIntegrations, {
      fields: [mcpOAuthCredentials.serverIntegrationId],
      references: [mcpServerIntegrations.id],
    }),
  })
);

export const mcpOAuthPendingAuthorizationsRelations = relations(
  mcpOAuthPendingAuthorizations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [mcpOAuthPendingAuthorizations.organizationId],
      references: [organizations.id],
    }),
    user: one(users, {
      fields: [mcpOAuthPendingAuthorizations.userId],
      references: [users.id],
    }),
    serverIntegration: one(mcpServerIntegrations, {
      fields: [mcpOAuthPendingAuthorizations.serverIntegrationId],
      references: [mcpServerIntegrations.id],
    }),
  })
);

export const mcpToolIndexRelations = relations(
  mcpToolIndex,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [mcpToolIndex.organizationId],
      references: [organizations.id],
    }),
    serverIntegration: one(mcpServerIntegrations, {
      fields: [mcpToolIndex.serverIntegrationId],
      references: [mcpServerIntegrations.id],
    }),
    activations: many(mcpSessionToolActivations),
  })
);

export const mcpSessionToolActivationsRelations = relations(
  mcpSessionToolActivations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [mcpSessionToolActivations.organizationId],
      references: [organizations.id],
    }),
    tool: one(mcpToolIndex, {
      fields: [mcpSessionToolActivations.mcpToolIndexId],
      references: [mcpToolIndex.id],
    }),
  })
);

export const contentTriggersRelations = relations(
  contentTriggers,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [contentTriggers.organizationId],
      references: [organizations.id],
    }),
    lookbackWindow: one(contentTriggerLookbackWindows, {
      fields: [contentTriggers.id],
      references: [contentTriggerLookbackWindows.triggerId],
    }),
  })
);

export const contentTriggerLookbackWindowsRelations = relations(
  contentTriggerLookbackWindows,
  ({ one }) => ({
    trigger: one(contentTriggers, {
      fields: [contentTriggerLookbackWindows.triggerId],
      references: [contentTriggers.id],
    }),
  })
);

export const repositoryOutputsRelations = relations(
  repositoryOutputs,
  ({ one }) => ({
    integration: one(githubIntegrations, {
      fields: [repositoryOutputs.repositoryId],
      references: [githubIntegrations.id],
    }),
  })
);

export const brandSettingsRelations = relations(
  brandSettings,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [brandSettings.organizationId],
      references: [organizations.id],
    }),
    references: many(brandReferences),
    guidelines: many(brandGuidelines),
    sitemaps: many(brandSitemaps),
  })
);

export const brandReferencesRelations = relations(
  brandReferences,
  ({ one }) => ({
    brandSettings: one(brandSettings, {
      fields: [brandReferences.brandSettingsId],
      references: [brandSettings.id],
    }),
  })
);

export const brandGuidelinesRelations = relations(
  brandGuidelines,
  ({ one, many }) => ({
    brandSettings: one(brandSettings, {
      fields: [brandGuidelines.brandSettingsId],
      references: [brandSettings.id],
    }),
    assets: many(brandGuidelineAssets),
    colors: many(brandGuidelineColors),
    fonts: many(brandGuidelineFonts),
    screenshots: many(brandGuidelineScreenshots),
    tokens: many(brandGuidelineTokens),
  })
);

export const brandGuidelineColorsRelations = relations(
  brandGuidelineColors,
  ({ one }) => ({
    guideline: one(brandGuidelines, {
      fields: [brandGuidelineColors.guidelineId],
      references: [brandGuidelines.id],
    }),
  })
);

export const brandGuidelineFontsRelations = relations(
  brandGuidelineFonts,
  ({ one }) => ({
    guideline: one(brandGuidelines, {
      fields: [brandGuidelineFonts.guidelineId],
      references: [brandGuidelines.id],
    }),
  })
);

export const brandGuidelineTokensRelations = relations(
  brandGuidelineTokens,
  ({ one }) => ({
    guideline: one(brandGuidelines, {
      fields: [brandGuidelineTokens.guidelineId],
      references: [brandGuidelines.id],
    }),
  })
);

export const brandGuidelineAssetsRelations = relations(
  brandGuidelineAssets,
  ({ one }) => ({
    guideline: one(brandGuidelines, {
      fields: [brandGuidelineAssets.guidelineId],
      references: [brandGuidelines.id],
    }),
  })
);

export const brandGuidelineScreenshotsRelations = relations(
  brandGuidelineScreenshots,
  ({ one }) => ({
    guideline: one(brandGuidelines, {
      fields: [brandGuidelineScreenshots.guidelineId],
      references: [brandGuidelines.id],
    }),
  })
);

export const brandSitemapsRelations = relations(
  brandSitemaps,
  ({ one, many }) => ({
    brandSettings: one(brandSettings, {
      fields: [brandSitemaps.brandSettingsId],
      references: [brandSettings.id],
    }),
    pages: many(brandSitemapPages),
  })
);

export const brandSitemapPagesRelations = relations(
  brandSitemapPages,
  ({ one }) => ({
    sitemap: one(brandSitemaps, {
      fields: [brandSitemapPages.sitemapId],
      references: [brandSitemaps.id],
    }),
  })
);

export const connectedSocialAccountsRelations = relations(
  connectedSocialAccounts,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [connectedSocialAccounts.organizationId],
      references: [organizations.id],
    }),
  })
);

export const trackedSocialAccountsRelations = relations(
  trackedSocialAccounts,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [trackedSocialAccounts.organizationId],
      references: [organizations.id],
    }),
  })
);

export const organizationNotificationSettingsRelations = relations(
  organizationNotificationSettings,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [organizationNotificationSettings.organizationId],
      references: [organizations.id],
    }),
  })
);

export const geoSettingsRelations = relations(geoSettings, ({ one }) => ({
  organization: one(organizations, {
    fields: [geoSettings.organizationId],
    references: [organizations.id],
  }),
  project: one(projects, {
    fields: [geoSettings.projectId],
    references: [projects.id],
  }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [projects.organizationId],
    references: [organizations.id],
  }),
  geoSettings: one(geoSettings),
  geoPrompts: many(geoPrompts),
  geoPromptSuggestions: many(geoPromptSuggestions),
  geoPromptSequences: many(geoPromptSequences),
  geoCompetitors: many(geoCompetitors),
  geoShelfSources: many(geoShelfSources),
  geoScans: many(geoScans),
  geoMentionChecks: many(geoMentionChecks),
  geoPersonas: many(geoPersonas),
  geoPersonaMemories: many(geoPersonaMemories),
  agentFeedback: many(agentFeedback),
}));

export const agentFeedbackRelations = relations(agentFeedback, ({ one }) => ({
  organization: one(organizations, {
    fields: [agentFeedback.organizationId],
    references: [organizations.id],
  }),
  project: one(projects, {
    fields: [agentFeedback.projectId],
    references: [projects.id],
  }),
}));

export const geoPromptSequencesRelations = relations(
  geoPromptSequences,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [geoPromptSequences.organizationId],
      references: [organizations.id],
    }),
    project: one(projects, {
      fields: [geoPromptSequences.projectId],
      references: [projects.id],
    }),
  })
);

export const socialExperimentsRelations = relations(
  socialExperiments,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [socialExperiments.organizationId],
      references: [organizations.id],
    }),
  })
);

export const geoPromptsRelations = relations(geoPrompts, ({ one }) => ({
  organization: one(organizations, {
    fields: [geoPrompts.organizationId],
    references: [organizations.id],
  }),
  project: one(projects, {
    fields: [geoPrompts.projectId],
    references: [projects.id],
  }),
}));

export const geoCompetitorsRelations = relations(geoCompetitors, ({ one }) => ({
  organization: one(organizations, {
    fields: [geoCompetitors.organizationId],
    references: [organizations.id],
  }),
  project: one(projects, {
    fields: [geoCompetitors.projectId],
    references: [projects.id],
  }),
}));

export const geoShelfSourcesRelations = relations(
  geoShelfSources,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [geoShelfSources.organizationId],
      references: [organizations.id],
    }),
    project: one(projects, {
      fields: [geoShelfSources.projectId],
      references: [projects.id],
    }),
    createdBy: one(users, {
      fields: [geoShelfSources.createdByUserId],
      references: [users.id],
    }),
  })
);

export const geoScansRelations = relations(geoScans, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [geoScans.organizationId],
    references: [organizations.id],
  }),
  project: one(projects, {
    fields: [geoScans.projectId],
    references: [projects.id],
  }),
  checks: many(geoMentionChecks),
  events: many(geoScanEvents),
}));

export const geoScanEventsRelations = relations(geoScanEvents, ({ one }) => ({
  scan: one(geoScans, {
    fields: [geoScanEvents.scanId],
    references: [geoScans.id],
  }),
}));

export const geoMentionChecksRelations = relations(
  geoMentionChecks,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [geoMentionChecks.organizationId],
      references: [organizations.id],
    }),
    project: one(projects, {
      fields: [geoMentionChecks.projectId],
      references: [projects.id],
    }),
    scan: one(geoScans, {
      fields: [geoMentionChecks.scanId],
      references: [geoScans.id],
    }),
    persona: one(geoPersonas, {
      fields: [geoMentionChecks.personaId],
      references: [geoPersonas.id],
    }),
  })
);

export const geoPersonasRelations = relations(geoPersonas, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [geoPersonas.organizationId],
    references: [organizations.id],
  }),
  project: one(projects, {
    fields: [geoPersonas.projectId],
    references: [projects.id],
  }),
  memories: many(geoPersonaMemories),
  mentionChecks: many(geoMentionChecks),
}));

export const geoPersonaMemoriesRelations = relations(
  geoPersonaMemories,
  ({ one }) => ({
    persona: one(geoPersonas, {
      fields: [geoPersonaMemories.personaId],
      references: [geoPersonas.id],
    }),
    organization: one(organizations, {
      fields: [geoPersonaMemories.organizationId],
      references: [organizations.id],
    }),
    project: one(projects, {
      fields: [geoPersonaMemories.projectId],
      references: [projects.id],
    }),
  })
);

export const geoPromptSuggestionsRelations = relations(
  geoPromptSuggestions,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [geoPromptSuggestions.organizationId],
      references: [organizations.id],
    }),
    project: one(projects, {
      fields: [geoPromptSuggestions.projectId],
      references: [projects.id],
    }),
    acceptedPrompt: one(geoPrompts, {
      fields: [geoPromptSuggestions.acceptedPromptId],
      references: [geoPrompts.id],
    }),
  })
);

export const geoAgentReadinessReportsRelations = relations(
  geoAgentReadinessReports,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [geoAgentReadinessReports.organizationId],
      references: [organizations.id],
    }),
    project: one(projects, {
      fields: [geoAgentReadinessReports.projectId],
      references: [projects.id],
    }),
  })
);

export const googleSearchConsoleIntegrationsRelations = relations(
  googleSearchConsoleIntegrations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [googleSearchConsoleIntegrations.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [googleSearchConsoleIntegrations.createdByUserId],
      references: [users.id],
    }),
  })
);

export const postCollectionsRelations = relations(
  postCollections,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [postCollections.organizationId],
      references: [organizations.id],
    }),
    posts: many(posts),
  })
);

export const postsRelations = relations(posts, ({ many, one }) => ({
  organization: one(organizations, {
    fields: [posts.organizationId],
    references: [organizations.id],
  }),
  collection: one(postCollections, {
    fields: [posts.collectionId],
    references: [postCollections.id],
  }),
  chatSessions: many(chatSessions),
  contentPublications: many(contentPublications),
}));

export const contentPublicationsRelations = relations(
  contentPublications,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [contentPublications.organizationId],
      references: [organizations.id],
    }),
    post: one(posts, {
      fields: [contentPublications.postId],
      references: [posts.id],
    }),
    repository: one(githubIntegrations, {
      fields: [contentPublications.repositoryId],
      references: [githubIntegrations.id],
    }),
  })
);

export const skillsRelations = relations(skills, ({ one }) => ({
  organization: one(organizations, {
    fields: [skills.organizationId],
    references: [organizations.id],
  }),
}));

export const autonomyMandatesRelations = relations(
  autonomyMandates,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [autonomyMandates.organizationId],
      references: [organizations.id],
    }),
    createdByUser: one(users, {
      fields: [autonomyMandates.createdByUserId],
      references: [users.id],
    }),
    goals: many(autonomyGoals),
    runs: many(autonomyRuns),
  })
);

export const autonomySignalsRelations = relations(
  autonomySignals,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [autonomySignals.organizationId],
      references: [organizations.id],
    }),
    coalescedIntoSignal: one(autonomySignals, {
      fields: [autonomySignals.coalescedIntoSignalId],
      references: [autonomySignals.id],
      relationName: "autonomySignalCoalescing",
    }),
    coalescedSignals: many(autonomySignals, {
      relationName: "autonomySignalCoalescing",
    }),
  })
);

export const autonomyGoalsRelations = relations(
  autonomyGoals,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [autonomyGoals.organizationId],
      references: [organizations.id],
    }),
    mandate: one(autonomyMandates, {
      fields: [autonomyGoals.mandateId],
      references: [autonomyMandates.id],
    }),
    runs: many(autonomyRuns),
    tasks: many(autonomyTasks),
  })
);

export const autonomyRunsRelations = relations(
  autonomyRuns,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [autonomyRuns.organizationId],
      references: [organizations.id],
    }),
    mandate: one(autonomyMandates, {
      fields: [autonomyRuns.mandateId],
      references: [autonomyMandates.id],
    }),
    goal: one(autonomyGoals, {
      fields: [autonomyRuns.goalId],
      references: [autonomyGoals.id],
    }),
    tasks: many(autonomyTasks),
    actions: many(autonomyActions),
    checkpoints: many(autonomyCheckpoints),
    outboxMessages: many(autonomyOutbox),
  })
);

export const autonomyTasksRelations = relations(
  autonomyTasks,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [autonomyTasks.organizationId],
      references: [organizations.id],
    }),
    goal: one(autonomyGoals, {
      fields: [autonomyTasks.goalId],
      references: [autonomyGoals.id],
    }),
    run: one(autonomyRuns, {
      fields: [autonomyTasks.runId],
      references: [autonomyRuns.id],
    }),
    actions: many(autonomyActions),
    checkpoints: many(autonomyCheckpoints),
  })
);

export const autonomyActionsRelations = relations(
  autonomyActions,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [autonomyActions.organizationId],
      references: [organizations.id],
    }),
    run: one(autonomyRuns, {
      fields: [autonomyActions.runId],
      references: [autonomyRuns.id],
    }),
    task: one(autonomyTasks, {
      fields: [autonomyActions.taskId],
      references: [autonomyTasks.id],
    }),
  })
);

export const autonomyCheckpointsRelations = relations(
  autonomyCheckpoints,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [autonomyCheckpoints.organizationId],
      references: [organizations.id],
    }),
    run: one(autonomyRuns, {
      fields: [autonomyCheckpoints.runId],
      references: [autonomyRuns.id],
    }),
    task: one(autonomyTasks, {
      fields: [autonomyCheckpoints.taskId],
      references: [autonomyTasks.id],
    }),
  })
);

export const autonomyOutboxRelations = relations(autonomyOutbox, ({ one }) => ({
  organization: one(organizations, {
    fields: [autonomyOutbox.organizationId],
    references: [organizations.id],
  }),
  run: one(autonomyRuns, {
    fields: [autonomyOutbox.runId],
    references: [autonomyRuns.id],
  }),
}));

export const autonomyClaimsRelations = relations(autonomyClaims, ({ one }) => ({
  organization: one(organizations, {
    fields: [autonomyClaims.organizationId],
    references: [organizations.id],
  }),
}));

export const autonomyControllerLeasesRelations = relations(
  autonomyControllerLeases,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [autonomyControllerLeases.organizationId],
      references: [organizations.id],
    }),
  })
);

export const geoProspectReportsRelations = relations(
  geoProspectReports,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [geoProspectReports.organizationId],
      references: [organizations.id],
    }),
    createdBy: one(users, {
      fields: [geoProspectReports.createdByUserId],
      references: [users.id],
    }),
  })
);

export const discussionComments = sqliteTable(
  "discussion_comments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    feedbackId: text("feedback_id").references(() => agentFeedback.id, {
      onDelete: "cascade",
    }),
    shelfSourceId: text("shelf_source_id").references(
      () => geoShelfSources.id,
      { onDelete: "cascade" }
    ),
    parentId: text("parent_id"),
    depth: integer("depth").notNull().default(0),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .defaultNow()
      .notNull(),
    editedAt: integer("edited_at", { mode: "timestamp_ms" }),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("discussionComments_feedback_idx").on(
      table.feedbackId,
      table.createdAt
    ),
    index("discussionComments_shelf_idx").on(
      table.shelfSourceId,
      table.createdAt
    ),
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
    }).onDelete("cascade"),
    check(
      "discussionComments_target_check",
      sql`((${table.feedbackId} IS NOT NULL) + (${table.shelfSourceId} IS NOT NULL)) = 1`
    ),
    check(
      "discussionComments_depth_check",
      sql`${table.depth} between 0 and 5`
    ),
  ]
);

export const discussionReactions = sqliteTable(
  "discussion_reactions",
  {
    id: text("id").primaryKey(),
    commentId: text("comment_id")
      .notNull()
      .references(() => discussionComments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
  },
  (table) => [
    uniqueIndex("discussionReactions_unique").on(
      table.commentId,
      table.userId,
      table.emoji
    ),
  ]
);
