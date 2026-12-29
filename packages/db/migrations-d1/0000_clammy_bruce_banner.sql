CREATE TABLE `agent_feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text,
	`source` text DEFAULT 'api' NOT NULL,
	`kind` text DEFAULT 'other' NOT NULL,
	`sentiment` text,
	`status` text DEFAULT 'new' NOT NULL,
	`title` text,
	`message` text NOT NULL,
	`agent_client` text,
	`agent_model` text,
	`tool_version` text,
	`user_agent` text,
	`context_url` text,
	`external_id` text,
	`idempotency_key` text,
	`metadata` text,
	`resolved_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `agentFeedback_organizationId_createdAt_idx` ON `agent_feedback` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `agentFeedback_organizationId_status_idx` ON `agent_feedback` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `agentFeedback_projectId_idx` ON `agent_feedback` (`project_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `agentFeedback_organizationId_idempotencyKey_uidx` ON `agent_feedback` (`organization_id`,`idempotency_key`);--> statement-breakpoint
CREATE TABLE `agent_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text,
	`chat_id` text,
	`surface` text NOT NULL,
	`content_id` text,
	`collection_id` text,
	`eve_session_id` text NOT NULL,
	`continuation_token` text,
	`stream_index` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chat_id`) REFERENCES `chat_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agentSessions_eveSessionId_uidx` ON `agent_sessions` (`eve_session_id`);--> statement-breakpoint
CREATE INDEX `agentSessions_organizationId_idx` ON `agent_sessions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `agentSessions_chatId_idx` ON `agent_sessions` (`chat_id`);--> statement-breakpoint
CREATE TABLE `autonomy_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`run_id` text NOT NULL,
	`task_id` text,
	`capability_name` text NOT NULL,
	`capability_version` integer NOT NULL,
	`idempotency_key` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`external_ref` text,
	`error` text,
	`started_at` integer,
	`finished_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `autonomy_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `autonomy_tasks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomyActions_organizationId_idx` ON `autonomy_actions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `autonomyActions_runId_idx` ON `autonomy_actions` (`run_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `autonomyActions_org_capability_idempotency_uidx` ON `autonomy_actions` (`organization_id`,`capability_name`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `autonomyActions_organizationId_status_idx` ON `autonomy_actions` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `autonomy_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`run_id` text NOT NULL,
	`task_id` text,
	`kind` text NOT NULL,
	`state` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `autonomy_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `autonomy_tasks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomyCheckpoints_organizationId_idx` ON `autonomy_checkpoints` (`organization_id`);--> statement-breakpoint
CREATE INDEX `autonomyCheckpoints_runId_idx` ON `autonomy_checkpoints` (`run_id`);--> statement-breakpoint
CREATE TABLE `autonomy_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`scope` text NOT NULL,
	`claim_key` text NOT NULL,
	`owner_token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `autonomyClaims_scope_claimKey_uidx` ON `autonomy_claims` (`scope`,`claim_key`);--> statement-breakpoint
CREATE INDEX `autonomyClaims_expiresAt_idx` ON `autonomy_claims` (`expires_at`);--> statement-breakpoint
CREATE TABLE `autonomy_controller_leases` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`owner_token` text NOT NULL,
	`fencing_token` integer DEFAULT 0 NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `autonomyControllerLeases_organizationId_idx` ON `autonomy_controller_leases` (`organization_id`);--> statement-breakpoint
CREATE TABLE `autonomy_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`mandate_id` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`status` text DEFAULT 'open' NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`origin_signal_ids` text DEFAULT '[]' NOT NULL,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mandate_id`) REFERENCES `autonomy_mandates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `autonomyGoals_organizationId_idx` ON `autonomy_goals` (`organization_id`);--> statement-breakpoint
CREATE INDEX `autonomyGoals_mandateId_idx` ON `autonomy_goals` (`mandate_id`);--> statement-breakpoint
CREATE INDEX `autonomyGoals_organizationId_status_idx` ON `autonomy_goals` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `autonomy_mandates` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`objective` text NOT NULL,
	`policy` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`qstash_schedule_id` text,
	`created_by_user_id` text,
	`paused_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomyMandates_organizationId_idx` ON `autonomy_mandates` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `autonomyMandates_organizationId_name_uidx` ON `autonomy_mandates` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `autonomy_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`run_id` text,
	`destination` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`last_error` text,
	`delivered_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `autonomy_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomyOutbox_organizationId_idx` ON `autonomy_outbox` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `autonomyOutbox_org_destination_dedupeKey_uidx` ON `autonomy_outbox` (`organization_id`,`destination`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `autonomyOutbox_status_nextAttemptAt_idx` ON `autonomy_outbox` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `autonomy_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`mandate_id` text NOT NULL,
	`mandate_version` integer NOT NULL,
	`goal_id` text,
	`trigger` text NOT NULL,
	`planner_input_hash` text,
	`planner_output` text,
	`status` text DEFAULT 'planning' NOT NULL,
	`cost_cents` integer DEFAULT 0 NOT NULL,
	`started_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mandate_id`) REFERENCES `autonomy_mandates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`goal_id`) REFERENCES `autonomy_goals`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomyRuns_organizationId_idx` ON `autonomy_runs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `autonomyRuns_mandateId_idx` ON `autonomy_runs` (`mandate_id`);--> statement-breakpoint
CREATE INDEX `autonomyRuns_goalId_idx` ON `autonomy_runs` (`goal_id`);--> statement-breakpoint
CREATE INDEX `autonomyRuns_organizationId_status_idx` ON `autonomy_runs` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `autonomy_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`source` text NOT NULL,
	`source_event_id` text,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`dedupe_hash` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`coalesced_into_signal_id` text,
	`occurred_at` integer NOT NULL,
	`processed_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`coalesced_into_signal_id`) REFERENCES `autonomy_signals`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomySignals_organizationId_idx` ON `autonomy_signals` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `autonomySignals_organizationId_dedupeHash_uidx` ON `autonomy_signals` (`organization_id`,`dedupe_hash`);--> statement-breakpoint
CREATE INDEX `autonomySignals_organizationId_status_occurredAt_idx` ON `autonomy_signals` (`organization_id`,`status`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `autonomy_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`goal_id` text NOT NULL,
	`run_id` text,
	`capability_name` text NOT NULL,
	`capability_version` integer DEFAULT 1 NOT NULL,
	`params` text NOT NULL,
	`depends_on_task_ids` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempt` integer DEFAULT 0 NOT NULL,
	`wait_until` integer,
	`result` text,
	`error_message` text,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`goal_id`) REFERENCES `autonomy_goals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `autonomy_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `autonomyTasks_organizationId_idx` ON `autonomy_tasks` (`organization_id`);--> statement-breakpoint
CREATE INDEX `autonomyTasks_goalId_idx` ON `autonomy_tasks` (`goal_id`);--> statement-breakpoint
CREATE INDEX `autonomyTasks_runId_idx` ON `autonomy_tasks` (`run_id`);--> statement-breakpoint
CREATE INDEX `autonomyTasks_organizationId_status_waitUntil_idx` ON `autonomy_tasks` (`organization_id`,`status`,`wait_until`);--> statement-breakpoint
CREATE TABLE `brand_guideline_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`guideline_id` text NOT NULL,
	`kind` text NOT NULL,
	`url` text NOT NULL,
	`storage_key` text,
	`format` text,
	`mime_type` text,
	`width` integer,
	`height` integer,
	`aspect_ratio` real,
	`variant` text NOT NULL,
	`captured_at` integer,
	`metadata` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`guideline_id`) REFERENCES `brand_guidelines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandGuidelineAssets_guidelineId_idx` ON `brand_guideline_assets` (`guideline_id`);--> statement-breakpoint
CREATE INDEX `brandGuidelineAssets_guideline_kind_idx` ON `brand_guideline_assets` (`guideline_id`,`kind`);--> statement-breakpoint
CREATE UNIQUE INDEX `brandGuidelineAssets_guideline_kind_variant_uidx` ON `brand_guideline_assets` (`guideline_id`,`kind`,`variant`);--> statement-breakpoint
CREATE TABLE `brand_guideline_colors` (
	`id` text PRIMARY KEY NOT NULL,
	`guideline_id` text NOT NULL,
	`role` text DEFAULT 'custom' NOT NULL,
	`name` text,
	`light_value` text NOT NULL,
	`dark_value` text,
	`usage` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`guideline_id`) REFERENCES `brand_guidelines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandGuidelineColors_guidelineId_idx` ON `brand_guideline_colors` (`guideline_id`);--> statement-breakpoint
CREATE INDEX `brandGuidelineColors_guideline_role_idx` ON `brand_guideline_colors` (`guideline_id`,`role`);--> statement-breakpoint
CREATE TABLE `brand_guideline_fonts` (
	`id` text PRIMARY KEY NOT NULL,
	`guideline_id` text NOT NULL,
	`role` text DEFAULT 'unknown' NOT NULL,
	`family` text NOT NULL,
	`weight` text,
	`size` text,
	`line_height` text,
	`source` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`guideline_id`) REFERENCES `brand_guidelines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandGuidelineFonts_guidelineId_idx` ON `brand_guideline_fonts` (`guideline_id`);--> statement-breakpoint
CREATE INDEX `brandGuidelineFonts_guideline_role_idx` ON `brand_guideline_fonts` (`guideline_id`,`role`);--> statement-breakpoint
CREATE TABLE `brand_guideline_screenshots` (
	`id` text PRIMARY KEY NOT NULL,
	`guideline_id` text NOT NULL,
	`kind` text NOT NULL,
	`url` text NOT NULL,
	`storage_key` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`format` text NOT NULL,
	`full_page` integer DEFAULT false NOT NULL,
	`captured_at` integer,
	`metadata` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`guideline_id`) REFERENCES `brand_guidelines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandGuidelineScreenshots_guidelineId_idx` ON `brand_guideline_screenshots` (`guideline_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `brandGuidelineScreenshots_guideline_kind_uidx` ON `brand_guideline_screenshots` (`guideline_id`,`kind`);--> statement-breakpoint
CREATE TABLE `brand_guideline_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`guideline_id` text NOT NULL,
	`type` text DEFAULT 'unknown' NOT NULL,
	`name` text NOT NULL,
	`value` text NOT NULL,
	`source` text,
	`metadata` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`guideline_id`) REFERENCES `brand_guidelines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandGuidelineTokens_guidelineId_idx` ON `brand_guideline_tokens` (`guideline_id`);--> statement-breakpoint
CREATE INDEX `brandGuidelineTokens_guideline_type_idx` ON `brand_guideline_tokens` (`guideline_id`,`type`);--> statement-breakpoint
CREATE TABLE `brand_guidelines` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_settings_id` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`context_dev_meta` text,
	`last_generated_at` integer,
	`last_generation_error` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`brand_settings_id`) REFERENCES `brand_settings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brandGuidelines_brandSettingsId_uidx` ON `brand_guidelines` (`brand_settings_id`);--> statement-breakpoint
CREATE INDEX `brandGuidelines_status_idx` ON `brand_guidelines` (`status`);--> statement-breakpoint
CREATE TABLE `brand_references` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_settings_id` text NOT NULL,
	`type` text NOT NULL,
	`content` text NOT NULL,
	`source_url` text,
	`source_snapshot_key` text,
	`source_content_hash` text,
	`source_captured_at` integer,
	`metadata` text,
	`note` text,
	`supermemory_document_id` text,
	`supermemory_memory_id` text,
	`supermemory_synced_at` integer,
	`supermemory_last_sync_error` text,
	`row_version` integer DEFAULT 0 NOT NULL,
	`applicable_to` text DEFAULT '["all"]' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`brand_settings_id`) REFERENCES `brand_settings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandReferences_brandSettingsId_idx` ON `brand_references` (`brand_settings_id`);--> statement-breakpoint
CREATE INDEX `brandReferences_brandSettingsId_sourceUrl_idx` ON `brand_references` (`brand_settings_id`,`source_url`);--> statement-breakpoint
CREATE TABLE `brand_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text DEFAULT 'Default' NOT NULL,
	`is_default` integer DEFAULT true NOT NULL,
	`website_url` text NOT NULL,
	`company_name` text,
	`company_description` text,
	`tone_profile` text,
	`custom_tone` text,
	`custom_instructions` text,
	`audience` text,
	`language` text DEFAULT 'English',
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "brandSettings_toneProfile_check" CHECK("brand_settings"."tone_profile" IS NULL OR "brand_settings"."tone_profile" IN ('Conversational', 'Professional', 'Casual', 'Formal'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brandSettings_org_name_uidx` ON `brand_settings` (`organization_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `brandSettings_org_default_uidx` ON `brand_settings` (`organization_id`) WHERE "brand_settings"."is_default" = true;--> statement-breakpoint
CREATE INDEX `brandSettings_organizationId_idx` ON `brand_settings` (`organization_id`);--> statement-breakpoint
CREATE TABLE `brand_sitemap_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`sitemap_id` text NOT NULL,
	`url` text NOT NULL,
	`path` text NOT NULL,
	`title` text,
	`category` text NOT NULL,
	`status_code` integer,
	`redirect_target` text,
	`word_count` integer,
	`text_ratio` real,
	`internal_links` integer,
	`external_links` integer,
	`crawled_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`sitemap_id`) REFERENCES `brand_sitemaps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandSitemapPages_sitemapId_idx` ON `brand_sitemap_pages` (`sitemap_id`);--> statement-breakpoint
CREATE INDEX `brandSitemapPages_sitemap_category_idx` ON `brand_sitemap_pages` (`sitemap_id`,`category`);--> statement-breakpoint
CREATE INDEX `brandSitemapPages_sitemap_category_wordCount_idx` ON `brand_sitemap_pages` (`sitemap_id`,`category`,"word_count" DESC);--> statement-breakpoint
CREATE UNIQUE INDEX `brandSitemapPages_sitemap_url_uidx` ON `brand_sitemap_pages` (`sitemap_id`,`url`);--> statement-breakpoint
CREATE TABLE `brand_sitemaps` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_settings_id` text NOT NULL,
	`label` text NOT NULL,
	`url` text NOT NULL,
	`hostname` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`total_pages` integer DEFAULT 0 NOT NULL,
	`indexed_pages` integer DEFAULT 0 NOT NULL,
	`failed_pages` integer DEFAULT 0 NOT NULL,
	`context_dev_meta` text,
	`last_crawl_started_at` integer,
	`last_crawled_at` integer,
	`last_crawl_error` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`brand_settings_id`) REFERENCES `brand_settings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brandSitemaps_brandSettingsId_idx` ON `brand_sitemaps` (`brand_settings_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `brandSitemaps_brandSettings_url_uidx` ON `brand_sitemaps` (`brand_settings_id`,`url`);--> statement-breakpoint
CREATE TABLE `chat_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`filename` text NOT NULL,
	`media_type` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_attachments_key_unique` ON `chat_attachments` (`key`);--> statement-breakpoint
CREATE INDEX `chatAttachments_organizationId_createdAt_idx` ON `chat_attachments` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `chatAttachments_userId_idx` ON `chat_attachments` (`user_id`);--> statement-breakpoint
CREATE TABLE `chat_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`content_id` text,
	`project_id` text,
	`title` text NOT NULL,
	`messages` text DEFAULT '[]' NOT NULL,
	`pinned_at` integer,
	`deleted_at` integer,
	`external_channel_source` text,
	`external_channel_id` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`content_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `chatSessions_organizationId_idx` ON `chat_sessions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `chatSessions_organizationId_deletedAt_idx` ON `chat_sessions` (`organization_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `chatSessions_org_project_idx` ON `chat_sessions` (`project_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `chatSessions_org_content_deleted_updated_idx` ON `chat_sessions` (`organization_id`,`content_id`,`deleted_at`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `chatSessions_org_externalChannel_uidx` ON `chat_sessions` (`organization_id`,`external_channel_source`,`external_channel_id`) WHERE "chat_sessions"."external_channel_source" IN ('discord', 'slack') AND "chat_sessions"."external_channel_id" IS NOT NULL AND "chat_sessions"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `connected_social_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_account_id` text NOT NULL,
	`username` text NOT NULL,
	`display_name` text NOT NULL,
	`profile_image_url` text,
	`verified` integer DEFAULT false NOT NULL,
	`verified_type` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `connectedSocialAccounts_organizationId_idx` ON `connected_social_accounts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `connectedSocialAccounts_org_provider_account_uidx` ON `connected_social_accounts` (`organization_id`,`provider`,`provider_account_id`);--> statement-breakpoint
CREATE TABLE `content_publications` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`post_id` text NOT NULL,
	`repository_id` text NOT NULL,
	`owner` text NOT NULL,
	`repo` text NOT NULL,
	`path` text NOT NULL,
	`branch` text NOT NULL,
	`pull_request_number` integer NOT NULL,
	`pull_request_url` text NOT NULL,
	`head_sha` text,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`repository_id`) REFERENCES `github_integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contentPublications_organizationId_idx` ON `content_publications` (`organization_id`);--> statement-breakpoint
CREATE INDEX `contentPublications_postId_idx` ON `content_publications` (`post_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `contentPublications_repository_pullRequest_uidx` ON `content_publications` (`repository_id`,`pull_request_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `contentPublications_open_post_uidx` ON `content_publications` (`post_id`) WHERE "content_publications"."status" = 'open';--> statement-breakpoint
CREATE INDEX `contentPublications_org_owner_repo_pr_idx` ON `content_publications` (`organization_id`,`owner`,`repo`,`pull_request_number`);--> statement-breakpoint
CREATE TABLE `content_trigger_lookback_windows` (
	`trigger_id` text PRIMARY KEY NOT NULL,
	`window` text NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`trigger_id`) REFERENCES `content_triggers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `content_triggers` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text DEFAULT 'Untitled Schedule' NOT NULL,
	`source_type` text NOT NULL,
	`source_config` text NOT NULL,
	`targets` text NOT NULL,
	`output_type` text NOT NULL,
	`output_config` text,
	`dedupe_hash` text NOT NULL,
	`qstash_schedule_id` text,
	`enabled` integer DEFAULT true NOT NULL,
	`auto_publish` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contentTriggers_organizationId_idx` ON `content_triggers` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `contentTriggers_organization_dedupe_uidx` ON `content_triggers` (`organization_id`,`dedupe_hash`);--> statement-breakpoint
CREATE TABLE `discussion_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`feedback_id` text,
	`shelf_source_id` text,
	`parent_id` text,
	`depth` integer DEFAULT 0 NOT NULL,
	`user_id` text,
	`body` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`edited_at` integer,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`feedback_id`) REFERENCES `agent_feedback`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shelf_source_id`) REFERENCES `geo_shelf_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`parent_id`) REFERENCES `discussion_comments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "discussionComments_target_check" CHECK((("discussion_comments"."feedback_id" IS NOT NULL) + ("discussion_comments"."shelf_source_id" IS NOT NULL)) = 1),
	CONSTRAINT "discussionComments_depth_check" CHECK("discussion_comments"."depth" between 0 and 5)
);
--> statement-breakpoint
CREATE INDEX `discussionComments_feedback_idx` ON `discussion_comments` (`feedback_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `discussionComments_shelf_idx` ON `discussion_comments` (`shelf_source_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `discussion_reactions` (
	`id` text PRIMARY KEY NOT NULL,
	`comment_id` text NOT NULL,
	`user_id` text NOT NULL,
	`emoji` text NOT NULL,
	FOREIGN KEY (`comment_id`) REFERENCES `discussion_comments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discussionReactions_unique` ON `discussion_reactions` (`comment_id`,`user_id`,`emoji`);--> statement-breakpoint
CREATE TABLE `geo_agent_readiness_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`target_url` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`score` real,
	`score_label` text,
	`score_breakdown` text DEFAULT 'null',
	`issues` text DEFAULT '[]' NOT NULL,
	`eligible_checks` integer,
	`report_url` text,
	`error_message` text,
	`scanned_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoAgentReadinessReports_organizationId_idx` ON `geo_agent_readiness_reports` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoAgentReadinessReports_projectId_createdAt_idx` ON `geo_agent_readiness_reports` (`project_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoAgentReadinessReports_projectId_running_uidx` ON `geo_agent_readiness_reports` (`project_id`) WHERE "geo_agent_readiness_reports"."status" = 'running';--> statement-breakpoint
CREATE TABLE `geo_competitors` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`domain` text,
	`synonyms` text DEFAULT '[]' NOT NULL,
	`kind` text DEFAULT 'direct' NOT NULL,
	`color` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoCompetitors_organizationId_idx` ON `geo_competitors` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoCompetitors_projectId_idx` ON `geo_competitors` (`project_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoCompetitors_projectId_name_uidx` ON `geo_competitors` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `geo_content_briefs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`brand_settings_id` text NOT NULL,
	`created_by_user_id` text,
	`topic` text NOT NULL,
	`brief` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`auto_approved` integer DEFAULT false NOT NULL,
	`run_id` text,
	`collection_id` text,
	`post_id` text,
	`humanized` integer DEFAULT false NOT NULL,
	`source_kind` text DEFAULT 'manual' NOT NULL,
	`source_id` text,
	`error` text,
	`approved_at` integer,
	`started_at` integer,
	`completed_at` integer,
	`published_at` integer,
	`rescan_scan_id` text,
	`rescan_requested_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`brand_settings_id`) REFERENCES `brand_settings`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`collection_id`) REFERENCES `post_collections`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `geoContentBriefs_organizationId_createdAt_idx` ON `geo_content_briefs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `geoContentBriefs_projectId_status_idx` ON `geo_content_briefs` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `geoContentBriefs_project_source_updated_idx` ON `geo_content_briefs` (`project_id`,`source_kind`,`source_id`,"updated_at" DESC);--> statement-breakpoint
CREATE UNIQUE INDEX `geoContentBriefs_open_source_uidx` ON `geo_content_briefs` (`project_id`,`source_kind`,`source_id`) WHERE "geo_content_briefs"."source_kind" <> 'manual' AND "geo_content_briefs"."source_id" IS NOT NULL AND "geo_content_briefs"."status" IN ('draft', 'approved', 'writing', 'failed');--> statement-breakpoint
CREATE TABLE `geo_mention_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`scan_id` text NOT NULL,
	`engine` text NOT NULL,
	`prompt_id` text NOT NULL,
	`sequence_id` text,
	`persona_id` text,
	`persona_snapshot` text,
	`turn` integer DEFAULT 0 NOT NULL,
	`prompt` text NOT NULL,
	`answer` text NOT NULL,
	`mentioned` integer NOT NULL,
	`owned_source_cited` integer DEFAULT false NOT NULL,
	`position` integer,
	`sentiment` text,
	`competitors` text DEFAULT '[]' NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`grounding` text DEFAULT '{"queries":[],"sources":[]}' NOT NULL,
	`language` text DEFAULT 'English' NOT NULL,
	`sources` text DEFAULT '[]' NOT NULL,
	`finish_reason` text,
	`prompt_tokens` integer,
	`output_tokens` integer,
	`reasoning_tokens` integer,
	`zdr_enforced` integer,
	`duration_ms` integer,
	`cost_usd` real,
	`judge_tokens` integer,
	`captured_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scan_id`) REFERENCES `geo_scans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`persona_id`) REFERENCES `geo_personas`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "geoMentionChecks_personaSnapshot_check" CHECK("geo_mention_checks"."persona_id" IS NULL OR "geo_mention_checks"."persona_snapshot" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `geoMentionChecks_organizationId_capturedAt_idx` ON `geo_mention_checks` (`organization_id`,`captured_at`);--> statement-breakpoint
CREATE INDEX `geoMentionChecks_projectId_capturedAt_idx` ON `geo_mention_checks` (`project_id`,`captured_at`);--> statement-breakpoint
CREATE INDEX `geoMentionChecks_projectEnginePrompt_idx` ON `geo_mention_checks` (`project_id`,`engine`,`prompt_id`,`captured_at`);--> statement-breakpoint
CREATE INDEX `geoMentionChecks_project_captured_cover_idx` ON `geo_mention_checks` (`project_id`,`captured_at`,`organization_id`,`language`,`engine`,`prompt_id`,`mentioned`,`owned_source_cited`,`position`,`sentiment`,`sequence_id`);--> statement-breakpoint
CREATE INDEX `geoMentionChecks_project_prompt_engine_captured_idx` ON `geo_mention_checks` (`project_id`,`prompt_id`,`engine`,"captured_at" DESC);--> statement-breakpoint
CREATE INDEX `geoMentionChecks_sequence_turn_engine_captured_idx` ON `geo_mention_checks` (`sequence_id`,`turn`,`engine`,"captured_at" DESC) WHERE "geo_mention_checks"."sequence_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `geoMentionChecks_scanId_idx` ON `geo_mention_checks` (`scan_id`);--> statement-breakpoint
CREATE INDEX `geoMentionChecks_personaId_capturedAt_idx` ON `geo_mention_checks` (`persona_id`,`captured_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoMentionChecks_scanEnginePromptTurnLanguage_uidx` ON `geo_mention_checks` (`scan_id`,`engine`,`prompt_id`,`turn`,`language`);--> statement-breakpoint
CREATE TABLE `geo_persona_memories` (
	`id` text PRIMARY KEY NOT NULL,
	`persona_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`persona_id`) REFERENCES `geo_personas`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoPersonaMemories_personaId_idx` ON `geo_persona_memories` (`persona_id`);--> statement-breakpoint
CREATE INDEX `geoPersonaMemories_projectId_idx` ON `geo_persona_memories` (`project_id`);--> statement-breakpoint
CREATE TABLE `geo_personas` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`company` text NOT NULL,
	`summary` text NOT NULL,
	`search_style` text NOT NULL,
	`profile` text NOT NULL,
	`conversation_prompts` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`archived_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoPersonas_organizationId_idx` ON `geo_personas` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoPersonas_projectId_idx` ON `geo_personas` (`project_id`);--> statement-breakpoint
CREATE TABLE `geo_prompt_sequences` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`steps` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoPromptSequences_organizationId_idx` ON `geo_prompt_sequences` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoPromptSequences_projectId_idx` ON `geo_prompt_sequences` (`project_id`);--> statement-breakpoint
CREATE TABLE `geo_prompt_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text,
	`prompt` text NOT NULL,
	`title` text,
	`source` text DEFAULT 'search_console' NOT NULL,
	`source_keywords` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`accepted_prompt_id` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`accepted_prompt_id`) REFERENCES `geo_prompts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `geoPromptSuggestions_organizationId_status_idx` ON `geo_prompt_suggestions` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `geoPromptSuggestions_projectId_status_idx` ON `geo_prompt_suggestions` (`project_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoPromptSuggestions_projectId_prompt_uidx` ON `geo_prompt_suggestions` (`project_id`,`prompt`);--> statement-breakpoint
CREATE TABLE `geo_prompts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`prompt` text NOT NULL,
	`title` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoPrompts_organizationId_idx` ON `geo_prompts` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoPrompts_projectId_idx` ON `geo_prompts` (`project_id`);--> statement-breakpoint
CREATE INDEX `geoPrompts_projectId_createdAt_idx` ON `geo_prompts` (`project_id`,"created_at" DESC);--> statement-breakpoint
CREATE TABLE `geo_prospect_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text,
	`share_token` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`company_name` text DEFAULT '' NOT NULL,
	`company_domain` text DEFAULT '' NOT NULL,
	`visibility_score` integer,
	`model_count` integer DEFAULT 0 NOT NULL,
	`prompt_count` integer DEFAULT 0 NOT NULL,
	`report` text NOT NULL,
	`last_scanned_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `geoProspectReports_organizationId_idx` ON `geo_prospect_reports` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoProspectReports_shareToken_uidx` ON `geo_prospect_reports` (`share_token`);--> statement-breakpoint
CREATE TABLE `geo_scan_events` (
	`id` text PRIMARY KEY NOT NULL,
	`scan_id` text NOT NULL,
	`run_id` text NOT NULL,
	`step` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`engine` text,
	`task_key` text,
	`error_code` text,
	`error_message` text,
	`usage` text,
	FOREIGN KEY (`scan_id`) REFERENCES `geo_scans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoScanEvents_scanId_startedAt_idx` ON `geo_scan_events` (`scan_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `geo_scans` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`plan` text,
	`plan_summary` text,
	`error_code` text,
	`error_message` text,
	`failed_stage` text,
	`retryable` integer,
	`started_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`finished_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`run_id` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cache_read_tokens` integer,
	`cache_write_tokens` integer,
	`reasoning_tokens` integer,
	`total_usd` real,
	`checks_total` integer,
	`checks_failed` integer,
	`mentions` integer,
	`duration_ms` integer,
	`usage_by_role` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoScans_organizationId_idx` ON `geo_scans` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoScans_projectId_startedAt_idx` ON `geo_scans` (`project_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `geo_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`company_name` text NOT NULL,
	`aliases` text DEFAULT '[]' NOT NULL,
	`competitors` text DEFAULT '[]' NOT NULL,
	`conversion_paths` text DEFAULT '[]' NOT NULL,
	`domains` text DEFAULT '[]' NOT NULL,
	`languages` text,
	`engines` text,
	`enforce_zdr` integer DEFAULT true NOT NULL,
	`track_without_search` integer DEFAULT false NOT NULL,
	`non_zdr_approved_engines` text DEFAULT '[]' NOT NULL,
	`paused_auto_prompt_ids` text DEFAULT '[]' NOT NULL,
	`removed_auto_prompt_ids` text DEFAULT '[]' NOT NULL,
	`ignored_gap_prompt_ids` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`scan_interval_hours` integer DEFAULT 24 NOT NULL,
	`sentiment_attempted_at` integer,
	`next_scan_at` integer,
	`scan_lease_until` integer,
	`scan_first_failed_at` integer,
	`scan_started_at` integer,
	`last_scan_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `geoSettings_organizationId_idx` ON `geo_settings` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoSettings_projectId_uidx` ON `geo_settings` (`project_id`);--> statement-breakpoint
CREATE TABLE `geo_shelf_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text NOT NULL,
	`url` text NOT NULL,
	`domain` text NOT NULL,
	`title` text,
	`kind` text NOT NULL,
	`ownership` text NOT NULL,
	`origin` text NOT NULL,
	`fetch_status` text NOT NULL,
	`last_fetched_at` integer,
	`citations` text NOT NULL,
	`placements` text NOT NULL,
	`opportunity` text,
	`created_by_user_id` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `geoShelfSources_organizationId_idx` ON `geo_shelf_sources` (`organization_id`);--> statement-breakpoint
CREATE INDEX `geoShelfSources_projectId_updatedAt_idx` ON `geo_shelf_sources` (`project_id`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `geoShelfSources_projectId_url_uidx` ON `geo_shelf_sources` (`project_id`,`url`);--> statement-breakpoint
CREATE TABLE `github_app_installations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`account_id` text NOT NULL,
	`account_login` text NOT NULL,
	`account_name` text,
	`account_avatar_url` text NOT NULL,
	`account_type` text NOT NULL,
	`repository_selection` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `githubAppInstallations_organizationId_idx` ON `github_app_installations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `githubAppInstallations_createdByUserId_idx` ON `github_app_installations` (`created_by_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `githubAppInstallations_organization_installation_uidx` ON `github_app_installations` (`organization_id`,`installation_id`);--> statement-breakpoint
CREATE TABLE `github_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`encrypted_token` text,
	`github_app_installation_id` text,
	`github_repository_id` text,
	`github_repository_private` integer,
	`owner` text,
	`repo` text,
	`default_branch` text,
	`repository_enabled` integer DEFAULT true NOT NULL,
	`encrypted_webhook_secret` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`github_app_installation_id`) REFERENCES `github_app_installations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `githubIntegrations_organizationId_idx` ON `github_integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `githubIntegrations_createdByUserId_idx` ON `github_integrations` (`created_by_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `githubIntegrations_organization_owner_repo_uidx` ON `github_integrations` (`organization_id`,`owner`,`repo`);--> statement-breakpoint
CREATE TABLE `google_search_console_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text,
	`google_account_email` text,
	`encrypted_access_token` text NOT NULL,
	`encrypted_refresh_token` text NOT NULL,
	`access_token_expires_at` integer NOT NULL,
	`site_url` text,
	`status` text DEFAULT 'active' NOT NULL,
	`qstash_schedule_id` text,
	`disconnecting_at` integer,
	`last_synced_at` integer,
	`last_error` text,
	`top_queries` text DEFAULT '[]' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `googleSearchConsoleIntegrations_organizationId_uidx` ON `google_search_console_integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `googleSearchConsoleIntegrations_createdByUserId_idx` ON `google_search_console_integrations` (`created_by_user_id`);--> statement-breakpoint
CREATE TABLE `granola_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`encrypted_api_key` text NOT NULL,
	`workspace_name` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `granolaIntegrations_organizationId_idx` ON `granola_integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `granolaIntegrations_createdByUserId_idx` ON `granola_integrations` (`created_by_user_id`);--> statement-breakpoint
CREATE TABLE `linear_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`encrypted_access_token` text,
	`linear_organization_id` text NOT NULL,
	`linear_organization_name` text,
	`linear_team_id` text,
	`linear_team_name` text,
	`encrypted_webhook_secret` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `linearIntegrations_organizationId_idx` ON `linear_integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `linearIntegrations_createdByUserId_idx` ON `linear_integrations` (`created_by_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `linearIntegrations_org_linearOrg_team_uidx` ON `linear_integrations` (`organization_id`,`linear_organization_id`,`linear_team_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `linearIntegrations_org_linearOrg_no_team_uidx` ON `linear_integrations` (`organization_id`,`linear_organization_id`) WHERE "linear_integrations"."linear_team_id" IS NULL;--> statement-breakpoint
CREATE TABLE `mcp_oauth_credentials` (
	`server_integration_id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`connected_by_user_id` text NOT NULL,
	`encrypted_tokens` text NOT NULL,
	`encrypted_client_information` text,
	`encrypted_authorization_server_information` text,
	`access_token_expires_at` integer,
	`access_token_refresh_at` integer,
	`status` text DEFAULT 'connected' NOT NULL,
	`token_version` integer DEFAULT 1 NOT NULL,
	`refresh_lease_id` text,
	`refresh_lease_expires_at` integer,
	`last_refreshed_at` integer,
	`last_error` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`server_integration_id`) REFERENCES `mcp_server_integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connected_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`,`server_integration_id`) REFERENCES `mcp_server_integrations`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "mcpOAuthCredentials_status_check" CHECK("mcp_oauth_credentials"."status" IN ('connected', 'refreshing', 'reauth_required'))
);
--> statement-breakpoint
CREATE INDEX `mcpOAuthCredentials_organizationId_idx` ON `mcp_oauth_credentials` (`organization_id`);--> statement-breakpoint
CREATE INDEX `mcpOAuthCredentials_connectedByUserId_idx` ON `mcp_oauth_credentials` (`connected_by_user_id`);--> statement-breakpoint
CREATE TABLE `mcp_oauth_pending_authorizations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`server_integration_id` text,
	`store_source_integration_id` text,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`description` text,
	`callback_path` text NOT NULL,
	`state_hash` text NOT NULL,
	`encrypted_state` text NOT NULL,
	`encrypted_code_verifier` text,
	`encrypted_client_information` text,
	`encrypted_authorization_server_information` text,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`server_integration_id`) REFERENCES `mcp_server_integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`,`server_integration_id`) REFERENCES `mcp_server_integrations`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`store_source_integration_id`) REFERENCES `mcp_server_integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_oauth_pending_authorizations_state_hash_unique` ON `mcp_oauth_pending_authorizations` (`state_hash`);--> statement-breakpoint
CREATE INDEX `mcpOAuthPendingAuthorizations_organizationId_idx` ON `mcp_oauth_pending_authorizations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `mcpOAuthPendingAuthorizations_userId_idx` ON `mcp_oauth_pending_authorizations` (`user_id`);--> statement-breakpoint
CREATE INDEX `mcpOAuthPendingAuthorizations_serverIntegrationId_idx` ON `mcp_oauth_pending_authorizations` (`server_integration_id`);--> statement-breakpoint
CREATE INDEX `mcpOAuthPendingAuthorizations_storeSourceIntegrationId_idx` ON `mcp_oauth_pending_authorizations` (`store_source_integration_id`);--> statement-breakpoint
CREATE INDEX `mcpOAuthPendingAuthorizations_expiresAt_idx` ON `mcp_oauth_pending_authorizations` (`expires_at`);--> statement-breakpoint
CREATE TABLE `mcp_server_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`description` text,
	`resource_type` text DEFAULT 'connection' NOT NULL,
	`author` text,
	`website_url` text,
	`brand_color` text,
	`logo_light_url` text,
	`logo_dark_url` text,
	`banner_url` text,
	`slug` text,
	`category` text,
	`store_featured_at` integer,
	`store_source_integration_id` text,
	`store_status` text DEFAULT 'draft' NOT NULL,
	`review_note` text,
	`submitted_at` integer,
	`reviewed_at` integer,
	`auth_type` text DEFAULT 'none' NOT NULL,
	`encrypted_headers` text DEFAULT '{}' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_tool_sync_at` integer,
	`tool_sync_status` text DEFAULT 'idle' NOT NULL,
	`tool_sync_error` text,
	`indexed_tool_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`store_source_integration_id`) REFERENCES `mcp_server_integrations`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "mcpServerIntegrations_authType_check" CHECK("mcp_server_integrations"."auth_type" IN ('none', 'headers', 'oauth')),
	CONSTRAINT "mcpServerIntegrations_storeStatus_check" CHECK("mcp_server_integrations"."store_status" IN ('draft', 'pending_review', 'live', 'rejected')),
	CONSTRAINT "mcpServerIntegrations_resourceType_check" CHECK("mcp_server_integrations"."resource_type" IN ('connection', 'store_listing')),
	CONSTRAINT "mcpServerIntegrations_category_check" CHECK("mcp_server_integrations"."category" IS NULL OR "mcp_server_integrations"."category" IN ('AI', 'Source control', 'Project management', 'Communication', 'Design', 'Notes', 'Deploys', 'Productivity', 'Marketing', 'Publishing')),
	CONSTRAINT "mcpServerIntegrations_resourceState_check" CHECK((
        ("mcp_server_integrations"."resource_type" = 'store_listing' AND "mcp_server_integrations"."store_source_integration_id" IS NULL)
        OR
        ("mcp_server_integrations"."resource_type" = 'connection' AND "mcp_server_integrations"."store_status" = 'draft' AND "mcp_server_integrations"."review_note" IS NULL AND "mcp_server_integrations"."submitted_at" IS NULL AND "mcp_server_integrations"."reviewed_at" IS NULL)
      ))
);
--> statement-breakpoint
CREATE INDEX `mcpServerIntegrations_resourceType_idx` ON `mcp_server_integrations` (`resource_type`);--> statement-breakpoint
CREATE INDEX `mcpServerIntegrations_storeStatus_idx` ON `mcp_server_integrations` (`store_status`);--> statement-breakpoint
CREATE INDEX `mcpServerIntegrations_organizationId_idx` ON `mcp_server_integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `mcpServerIntegrations_createdByUserId_idx` ON `mcp_server_integrations` (`created_by_user_id`);--> statement-breakpoint
CREATE INDEX `mcpServerIntegrations_storeSourceIntegrationId_idx` ON `mcp_server_integrations` (`store_source_integration_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mcpServerIntegrations_org_id_uidx` ON `mcp_server_integrations` (`organization_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mcpServerIntegrations_org_resourceType_name_uidx` ON `mcp_server_integrations` (`organization_id`,`resource_type`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `mcpServerIntegrations_org_storeSource_uidx` ON `mcp_server_integrations` (`organization_id`,`store_source_integration_id`) WHERE "mcp_server_integrations"."store_source_integration_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `mcpServerIntegrations_storeListing_slug_uidx` ON `mcp_server_integrations` (`slug`) WHERE "mcp_server_integrations"."resource_type" = 'store_listing';--> statement-breakpoint
CREATE TABLE `mcp_session_tool_activations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`session_id` text NOT NULL,
	`surface` text NOT NULL,
	`mcp_tool_index_id` text NOT NULL,
	`runtime_tool_name` text NOT NULL,
	`source_query` text,
	`activated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`last_used_at` integer,
	`expires_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mcp_tool_index_id`) REFERENCES `mcp_tool_index`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`,`mcp_tool_index_id`) REFERENCES `mcp_tool_index`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcpSessionToolActivations_session_tool_uidx` ON `mcp_session_tool_activations` (`organization_id`,`session_id`,`surface`,`mcp_tool_index_id`);--> statement-breakpoint
CREATE INDEX `mcpSessionToolActivations_session_idx` ON `mcp_session_tool_activations` (`organization_id`,`session_id`,`surface`);--> statement-breakpoint
CREATE INDEX `mcpSessionToolActivations_expiresAt_idx` ON `mcp_session_tool_activations` (`expires_at`);--> statement-breakpoint
CREATE TABLE `mcp_tool_index` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`server_integration_id` text NOT NULL,
	`server_tool_name` text NOT NULL,
	`runtime_tool_name` text NOT NULL,
	`title` text,
	`description` text,
	`action_phrase_present` text,
	`action_phrase_past` text,
	`input_schema` text NOT NULL,
	`output_schema` text,
	`annotations` text,
	`meta` text,
	`schema_hash` text NOT NULL,
	`search_text` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`last_seen_at` integer,
	`last_indexed_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`error_message` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`server_integration_id`) REFERENCES `mcp_server_integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`,`server_integration_id`) REFERENCES `mcp_server_integrations`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcpToolIndex_server_tool_uidx` ON `mcp_tool_index` (`server_integration_id`,`server_tool_name`);--> statement-breakpoint
CREATE UNIQUE INDEX `mcpToolIndex_org_id_uidx` ON `mcp_tool_index` (`organization_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mcpToolIndex_org_runtime_tool_uidx` ON `mcp_tool_index` (`organization_id`,`runtime_tool_name`);--> statement-breakpoint
CREATE INDEX `mcpToolIndex_organizationId_status_idx` ON `mcp_tool_index` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `mcpToolIndex_serverIntegrationId_status_idx` ON `mcp_tool_index` (`server_integration_id`,`status`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `members_organizationId_idx` ON `members` (`organization_id`);--> statement-breakpoint
CREATE INDEX `members_userId_idx` ON `members` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_organizationId_userId_uidx` ON `members` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `onboarding_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`data` text,
	`dismissed` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `onboardingSuggestions_org_type_idx` ON `onboarding_suggestions` (`organization_id`,`type`);--> statement-breakpoint
CREATE TABLE `organization_notification_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`scheduled_content_creation` integer DEFAULT false NOT NULL,
	`scheduled_content_failed` integer DEFAULT true NOT NULL,
	`scheduled_content_skipped` integer DEFAULT false NOT NULL,
	`marketing_emails` integer DEFAULT true NOT NULL,
	`daily_summary` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orgNotificationSettings_organizationId_uidx` ON `organization_notification_settings` (`organization_id`);--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`logo` text,
	`created_at` integer NOT NULL,
	`metadata` text,
	`heard_about_notra_source` text,
	`heard_about_notra_other` text,
	`geo_ingest_token_generation` integer DEFAULT 1 NOT NULL,
	`feedback_ingest_token_generation` integer DEFAULT 1 NOT NULL,
	`onboarding_completed` integer DEFAULT false NOT NULL,
	`onboarding_dismissed` integer DEFAULT false NOT NULL,
	`onboarding_agent_ran` integer DEFAULT false NOT NULL,
	`onboarding_agent_started_at` integer,
	`workos_org_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organizations_slug_unique` ON `organizations` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `organizations_workos_org_id_unique` ON `organizations` (`workos_org_id`);--> statement-breakpoint
CREATE TABLE `post_collections` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text,
	`source` text NOT NULL,
	`source_id` text,
	`name` text NOT NULL,
	`name_source` text DEFAULT 'generated' NOT NULL,
	`content_types` text DEFAULT '[]' NOT NULL,
	`source_metadata` text,
	`expected_post_count` integer,
	`completed_post_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `post_collections_org_created_at_idx` ON `post_collections` (`organization_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `post_collections_source_idx` ON `post_collections` (`organization_id`,`source`,`source_id`);--> statement-breakpoint
CREATE INDEX `post_collections_org_project_idx` ON `post_collections` (`project_id`,`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `post_collections_chat_source_uidx` ON `post_collections` (`organization_id`,`source`,`source_id`) WHERE "post_collections"."source" = 'chat' AND "post_collections"."source_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `posts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`collection_id` text NOT NULL,
	`title` text NOT NULL,
	`slug` text,
	`content` text NOT NULL,
	`html_url` text,
	`markdown` text,
	`recommendations` text,
	`content_type` text NOT NULL,
	`content_subtype` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`source_metadata` text,
	`github_publish` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`collection_id`) REFERENCES `post_collections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `posts_org_slug_uidx` ON `posts` (`organization_id`,`slug`) WHERE "posts"."slug" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `posts_org_createdAt_id_idx` ON `posts` (`organization_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `posts_collection_id_idx` ON `posts` (`collection_id`);--> statement-breakpoint
CREATE INDEX `posts_org_createdAt_status_idx` ON `posts` (`organization_id`,`created_at`,`status`);--> statement-breakpoint
CREATE INDEX `posts_org_published_createdAt_idx` ON `posts` (`organization_id`,`created_at`) WHERE "posts"."status" = 'published';--> statement-breakpoint
CREATE INDEX `posts_org_content_type_updated_at_idx` ON `posts` (`organization_id`,`content_type`,"updated_at" DESC);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`brand_settings_id` text NOT NULL,
	`geo_ingest_token_generation` integer DEFAULT 1 NOT NULL,
	`gsc_site_url` text,
	`gsc_top_queries` text DEFAULT '[]' NOT NULL,
	`gsc_last_synced_at` integer,
	`gsc_last_error` text,
	`is_sample` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`brand_settings_id`) REFERENCES `brand_settings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `projects_organizationId_idx` ON `projects` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_organizationId_sample_uidx` ON `projects` (`organization_id`) WHERE "projects"."is_sample" = true;--> statement-breakpoint
CREATE TABLE `repository_outputs` (
	`id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`output_type` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`repository_id`) REFERENCES `github_integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `repositoryOutputs_repositoryId_idx` ON `repository_outputs` (`repository_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `repositoryOutputs_repository_outputType_uidx` ON `repository_outputs` (`repository_id`,`output_type`);--> statement-breakpoint
CREATE TABLE `skills` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`content` text NOT NULL,
	`is_system` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `skills_organizationId_idx` ON `skills` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `skills_org_name_uidx` ON `skills` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `slack_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`encrypted_bot_token` text NOT NULL,
	`slack_team_id` text NOT NULL,
	`slack_team_name` text,
	`slack_bot_user_id` text,
	`allowed_channel_ids` text,
	`notification_channel_id` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `slackIntegrations_organizationId_idx` ON `slack_integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `slackIntegrations_createdByUserId_idx` ON `slack_integrations` (`created_by_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `slackIntegrations_teamId_uidx` ON `slack_integrations` (`slack_team_id`);--> statement-breakpoint
CREATE TABLE `social_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_account_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`scope` text,
	`access_token_expires_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `socialConnections_userId_provider_uidx` ON `social_connections` (`user_id`,`provider`);--> statement-breakpoint
CREATE INDEX `socialConnections_userId_idx` ON `social_connections` (`user_id`);--> statement-breakpoint
CREATE INDEX `socialConnections_provider_providerAccountId_idx` ON `social_connections` (`provider`,`provider_account_id`);--> statement-breakpoint
CREATE TABLE `social_experiments` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`hypothesis` text,
	`provider` text NOT NULL,
	`variant_a_post_id` text NOT NULL,
	`variant_b_post_id` text NOT NULL,
	`metric` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`winner` text,
	`started_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`ended_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `socialExperiments_organizationId_idx` ON `social_experiments` (`organization_id`);--> statement-breakpoint
CREATE TABLE `tracked_social_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_account_id` text NOT NULL,
	`username` text NOT NULL,
	`display_name` text,
	`profile_image_url` text,
	`verified` integer DEFAULT false NOT NULL,
	`verified_type` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `trackedSocialAccounts_organizationId_idx` ON `tracked_social_accounts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `trackedSocialAccounts_org_provider_account_uidx` ON `tracked_social_accounts` (`organization_id`,`provider`,`provider_account_id`);--> statement-breakpoint
CREATE TABLE `user_backup_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`used_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_backup_codes_userId_idx` ON `user_backup_codes` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_backup_codes_userId_codeHash_uidx` ON `user_backup_codes` (`user_id`,`code_hash`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
	`role` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`hide_personal_data` integer DEFAULT false NOT NULL,
	`show_agent_stats` integer DEFAULT false NOT NULL,
	`workos_user_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_workos_user_id_unique` ON `users` (`workos_user_id`);