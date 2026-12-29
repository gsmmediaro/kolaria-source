import {
  defineCloudflareConfig,
  type OpenNextConfig,
} from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

// Proven kolaria OpenNext pattern (kolaria-backup-20260927).
// Requires @opennextjs/cloudflare + wrangler as dashboard (dev)Dependencies.
//
// `defineCloudflareConfig` does not forward `functions`. Merge them only when
// CF_WORKER_SPLIT=1. Default (unset) is a plain monolith for the 64 MiB
// uncompressed Workers Paid gate. Named-function packaging that returned 1101
// at runtime is not the measurement path.
const base = defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
});

// CF_WORKER_SPLIT: "1"/"all" carves every group below; a comma list
// (e.g. "onboarding") carves only the named groups.
const splitEnv = process.env.CF_WORKER_SPLIT;
const splitAll = splitEnv === "1" || splitEnv === "all";
const splitList = splitAll
  ? null
  : (splitEnv ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

// Named functions run as standalone workers: they need the same runtime
// override the CF adapter gives `default`, otherwise their handlers expect
// API Gateway events (aws-apigw-v2 converter) and crash on fetch Requests.
const fnOverride = {
  wrapper: "cloudflare-node",
  converter: "edge",
  proxyExternalRequest: "fetch",
  incrementalCache: () => r2IncrementalCache,
  tagCache: "dummy",
  queue: "dummy",
  cdnInvalidation: "dummy",
} as const;

const allFunctions: NonNullable<OpenNextConfig["functions"]> = {
  rpc: {
    routes: ["app/rpc/[[...rest]]/route"],
    patterns: ["/rpc*"],
    override: fnOverride,
  },
  chat: {
    routes: [
      "app/api/organizations/[organizationId]/chat/route",
      "app/api/organizations/[organizationId]/chat/posts/route",
      "app/api/organizations/[organizationId]/chat/sessions/route",
      "app/api/organizations/[organizationId]/chat/[chatId]/route",
      "app/api/organizations/[organizationId]/chat/[chatId]/stream/route",
      "app/api/organizations/[organizationId]/chat/[chatId]/stop/route",
      "app/api/organizations/[organizationId]/chat/[chatId]/relay/route",
      "app/api/organizations/[organizationId]/chat/[chatId]/relay-approval/route",
      "app/api/organizations/[organizationId]/chat/[chatId]/mirror-stream/route",
      "app/api/organizations/[organizationId]/content/[contentId]/chat/route",
      "app/api/organizations/[organizationId]/content/[contentId]/chat/[chatId]/route",
      "app/api/organizations/[organizationId]/dashboard-agent/chat/route",
      "app/api/organizations/[organizationId]/dashboard-agent/chat/[chatId]/route",
    ],
    patterns: [
      "/api/organizations/*/chat*",
      "/api/organizations/*/content/*/chat*",
      "/api/organizations/*/dashboard-agent/chat*",
    ],
    override: fnOverride,
  },
  workflows: {
    routes: [
      "app/.well-known/workflow/v1/flow/route",
      "app/.well-known/workflow/v1/step/route",
      "app/.well-known/workflow/v1/webhook/[token]/route",
      "app/api/workflows/world-qstash/route",
      "app/api/workflows/gsc-sync/route",
      "app/api/workflows/iris/route",
      "app/api/workflows/schedule/route",
      "app/api/workflows/social-analytics-sync/route",
      "app/api/internal/workflows/agent-readiness/route",
      "app/api/internal/workflows/brand-analysis/route",
      "app/api/internal/workflows/content-publication-sync-repair/route",
      "app/api/internal/workflows/geo-scan/route",
      "app/api/internal/workflows/geo-writer/route",
      "app/api/internal/workflows/on-demand-content/route",
    ],
    patterns: [
      "/.well-known/workflow*",
      "/api/workflows*",
      "/api/internal/workflows*",
    ],
    override: fnOverride,
  },
  // All remaining /api/* routes. Carving them off the default worker keeps
  // the browser's concurrent API burst (session/auth/autumn/RSC prefetches)
  // out of the pages isolate, which was tripping the 128 MiB memory cap.
  api: {
    routes: [
      "app/api/autumn/[...all]/route",
      "app/api/command-palette/navigate/route",
      "app/api/cron/daily-summary/route",
      "app/api/cron/geo-scan/route",
      "app/api/cron/monitoring/route",
      "app/api/geo/ingest/route",
      "app/api/healthcheck/route",
      "app/api/integrations/github/callback/route",
      "app/api/integrations/google-search-console/authorize/route",
      "app/api/integrations/google-search-console/callback/route",
      "app/api/integrations/linear/authorize/route",
      "app/api/integrations/linear/callback/route",
      "app/api/integrations/mcp/oauth/callback/route",
      "app/api/integrations/slack/authorize/route",
      "app/api/integrations/slack/callback/route",
      "app/api/internal/geo/sequence-run/route",
      "app/api/internal/geo/writer-plan/route",
      "app/api/mcp/route",
      "app/api/organizations/[organizationId]/agent/[...eve]/route",
      "app/api/organizations/[organizationId]/brand-identities/[voiceId]/sitemaps/[sitemapId]/pages/route",
      "app/api/organizations/[organizationId]/brand-identities/[voiceId]/sitemaps/[sitemapId]/route",
      "app/api/organizations/[organizationId]/brand-identities/[voiceId]/sitemaps/route",
      "app/api/realtime/route",
      "app/api/session/route",
      "app/api/social-accounts/callback/route",
      "app/api/uploads/content-image/route",
      "app/api/uploads/content-images/[...key]/route",
      "app/api/webhooks/[provider]/[organizationId]/[integrationId]/[repositoryId]/route",
      "app/api/webhooks/github/app/route",
      "app/api/webhooks/workos/route",
    ],
    patterns: ["/api*"],
    override: fnOverride,
  },
  onboarding: {
    routes: [
      "app/onboarding/page",
      "app/onboarding/pricing/page",
      "app/onboarding/workspace/page",
      "app/onboarding/visibility/page",
      "app/onboarding/competitors/page",
    ],
    patterns: ["/onboarding*"],
    override: fnOverride,
  },
};

const splitFunctions =
  splitAll || (splitList && splitList.length > 0)
    ? Object.fromEntries(
        Object.entries(allFunctions).filter(
          ([name]) => splitAll || (splitList ?? []).includes(name)
        )
      )
    : undefined;

const config: OpenNextConfig = {
  ...base,
  ...(splitFunctions ? { functions: splitFunctions } : {}),
};

export default config;
