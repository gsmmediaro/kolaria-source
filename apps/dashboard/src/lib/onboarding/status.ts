import { db } from "@notra/db/drizzle";
import {
  brandSettings,
  contentTriggers,
  geoSettings,
  githubIntegrations,
  organizations,
} from "@notra/db/schema";
import { eq, sql } from "drizzle-orm";

/**
 * One-row status flags for the onboarding sidebar. Mounted on every page, so
 * it is a single round trip instead of five. Columns in a single-table
 * select render unqualified, so the exists probes bind the organization id as
 * a parameter instead of correlating.
 *
 * `exists()` is a raw sql field (no column encoder), so the pg-codec cannot
 * swap it: pg decodes a real boolean, D1 returns 0/1. `.mapWith(Boolean)`
 * normalizes both to a strict boolean.
 */
export async function queryOnboardingStatus(organizationId: string) {
  const [org] = await db
    .select({
      onboardingCompleted: organizations.onboardingCompleted,
      onboardingDismissed: organizations.onboardingDismissed,
      hasBrandIdentity:
        sql<boolean>`exists (select 1 from ${brandSettings} where ${brandSettings.organizationId} = ${organizationId})`.mapWith(
          Boolean
        ),
      hasIntegration:
        sql<boolean>`exists (select 1 from ${githubIntegrations} where ${githubIntegrations.organizationId} = ${organizationId})`.mapWith(
          Boolean
        ),
      hasSchedule:
        sql<boolean>`exists (select 1 from ${contentTriggers} where ${contentTriggers.organizationId} = ${organizationId} and ${contentTriggers.sourceType} = 'cron')`.mapWith(
          Boolean
        ),
      hasGeoTracking:
        sql<boolean>`exists (select 1 from ${geoSettings} where ${geoSettings.organizationId} = ${organizationId})`.mapWith(
          Boolean
        ),
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return org;
}
