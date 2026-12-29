import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { headers } from "next/headers";
import type { NextRequest } from "next/server";

import { COMPANY_LOGO_RATE_LIMIT_PER_QUERY_PER_MINUTE } from "@/constants/company-logo";

const redisReady =
  Boolean(process.env.UPSTASH_REDIS_REST_URL) &&
  Boolean(process.env.UPSTASH_REDIS_REST_TOKEN) &&
  process.env.UPSTASH_REDIS_REST_TOKEN !== "dev-shim";

// ponytail: process-local allow-all until a real Upstash REST URL exists.
export type RateLimiter = Pick<Ratelimit, "limit">;

const openLimiter: RateLimiter = {
  limit: async () => ({
    success: true,
    limit: 1,
    remaining: 1,
    reset: Date.now() + 60_000,
    pending: Promise.resolve(),
  }),
};

const redis = redisReady ? Redis.fromEnv() : null;

function limit(
  options: Omit<ConstructorParameters<typeof Ratelimit>[0], "redis">
) {
  if (!redis) {
    return openLimiter;
  }
  return new Ratelimit({ redis, ...options });
}

export const ratelimit = {
  fetchTweet: limit({
    prefix: "ratelimit:fetch-tweet",
    limiter: Ratelimit.slidingWindow(30, "1m"),
  }),
  importTweets: limit({
    prefix: "ratelimit:import-tweets",
    limiter: Ratelimit.slidingWindow(20, "1m"),
  }),
  mcpConnection: limit({
    prefix: "ratelimit:mcp-connection",
    limiter: Ratelimit.slidingWindow(10, "1m"),
  }),
  githubProbe: limit({
    prefix: "ratelimit:github-probe",
    limiter: Ratelimit.slidingWindow(30, "1m"),
  }),
  githubAppRepositories: limit({
    prefix: "ratelimit:github-app-repositories",
    limiter: Ratelimit.slidingWindow(60, "1m"),
  }),
  githubAppCallback: limit({
    prefix: "ratelimit:github-app-callback",
    limiter: Ratelimit.slidingWindow(10, "1m"),
  }),
  githubPublish: limit({
    prefix: "ratelimit:github-publish",
    limiter: Ratelimit.slidingWindow(10, "1m"),
  }),
  granolaConnection: limit({
    prefix: "ratelimit:granola-connection",
    limiter: Ratelimit.slidingWindow(10, "1m"),
  }),
  internalWorkflowStart: limit({
    prefix: "ratelimit:internal-workflow-start",
    limiter: Ratelimit.slidingWindow(30, "1m"),
  }),
  onboardingBrandAnalysis: limit({
    prefix: "ratelimit:onboarding-brand-analysis",
    limiter: Ratelimit.slidingWindow(2, "10m"),
  }),
  companyLogo: limit({
    prefix: "ratelimit:company-logo",
    limiter: Ratelimit.slidingWindow(
      COMPANY_LOGO_RATE_LIMIT_PER_QUERY_PER_MINUTE,
      "1m"
    ),
  }),
  onboardingAgent: limit({
    prefix: "ratelimit:onboarding-agent",
    limiter: Ratelimit.slidingWindow(2, "10m"),
  }),
  commandPaletteNavigate: limit({
    prefix: "ratelimit:cmdk-navigate",
    limiter: Ratelimit.slidingWindow(15, "1m"),
  }),
  chatStream: limit({
    prefix: "ratelimit:chat-stream",
    limiter: Ratelimit.slidingWindow(30, "1m"),
  }),
  chatStop: limit({
    prefix: "ratelimit:chat-stop",
    limiter: Ratelimit.slidingWindow(30, "1m"),
  }),
  chatRelay: limit({
    prefix: "ratelimit:chat-relay",
    limiter: Ratelimit.slidingWindow(20, "1m"),
  }),
  geoIngest: limit({
    prefix: "ratelimit:geo-ingest",
    limiter: Ratelimit.slidingWindow(1000, "1m"),
  }),
  slackOAuth: limit({
    prefix: "ratelimit:slack-oauth",
    limiter: Ratelimit.slidingWindow(10, "10m"),
  }),
  gscOAuth: limit({
    prefix: "ratelimit:gsc-oauth",
    limiter: Ratelimit.slidingWindow(10, "10m"),
  }),
  geoWriterPlan: limit({
    prefix: "ratelimit:geo-writer-plan",
    limiter: Ratelimit.slidingWindow(10, "10m"),
  }),
  geoSequenceRun: limit({
    prefix: "ratelimit:geo-sequence-run",
    limiter: Ratelimit.slidingWindow(10, "10m"),
  }),
  geoSequencesGenerate: limit({
    prefix: "ratelimit:geo-sequences-generate",
    limiter: Ratelimit.slidingWindow(5, "10m"),
  }),
  geoPersonasGenerate: limit({
    prefix: "ratelimit:geo-personas-generate",
    limiter: Ratelimit.slidingWindow(5, "10m"),
  }),
  geoPersonaRun: limit({
    prefix: "ratelimit:geo-persona-run",
    limiter: Ratelimit.slidingWindow(10, "10m"),
  }),
  geoCompetitorSuggestions: limit({
    prefix: "ratelimit:geo-competitor-suggestions",
    limiter: Ratelimit.slidingWindow(10, "10m"),
  }),
  geoBrandSearch: limit({
    prefix: "ratelimit:geo-brand-search",
    limiter: Ratelimit.slidingWindow(60, "1m"),
  }),
  geoShelfPreview: limit({
    prefix: "ratelimit:geo-shelf-preview",
    limiter: Ratelimit.slidingWindow(30, "1m"),
  }),
  gscSync: limit({
    prefix: "ratelimit:gsc-sync",
    limiter: Ratelimit.slidingWindow(5, "10m"),
  }),
  signIn: limit({
    prefix: "ratelimit:auth-sign-in",
    limiter: Ratelimit.slidingWindow(5, "1m"),
  }),
  signUp: limit({
    prefix: "ratelimit:auth-sign-up",
    limiter: Ratelimit.slidingWindow(5, "1m"),
  }),
  forgotPassword: limit({
    prefix: "ratelimit:auth-forgot-password",
    limiter: Ratelimit.slidingWindow(3, "1m"),
  }),
  socialSignInStart: limit({
    prefix: "ratelimit:auth-social-start",
    limiter: Ratelimit.slidingWindow(10, "1m"),
  }),
  mfaVerify: limit({
    analytics: true,
    prefix: "ratelimit:auth-mfa-verify",
    limiter: Ratelimit.slidingWindow(5, "1m"),
  }),
  backupCode: limit({
    analytics: true,
    prefix: "ratelimit:auth-backup-code",
    limiter: Ratelimit.slidingWindow(5, "10m"),
  }),
};

export function getClientIpFromHeaders(headersList: Headers): string {
  if (process.env.VERCEL !== "1") {
    return `unknown:${crypto.randomUUID()}`;
  }

  return (
    headersList.get("x-vercel-forwarded-for")?.trim() ||
    `unknown:${crypto.randomUUID()}`
  );
}

export function getClientIp(request: NextRequest): string {
  if (process.env.VERCEL !== "1") {
    return "unknown";
  }

  return request.headers.get("x-vercel-forwarded-for")?.trim() || "unknown";
}

export async function isRateLimited(
  limiter: RateLimiter,
  key: string
): Promise<boolean> {
  if (shouldSkipRateLimiting()) {
    return false;
  }

  const headersList = await headers();
  const ip = getClientIpFromHeaders(headersList);
  const { success } = await limiter.limit(`${ip}:${key.toLowerCase()}`);
  return !success;
}

export async function isAccountRateLimited(
  limiter: RateLimiter,
  key: string
): Promise<boolean> {
  if (shouldSkipRateLimiting()) {
    return false;
  }
  const { success } = await limiter.limit(key.toLowerCase());
  return !success;
}

function shouldSkipRateLimiting() {
  return (
    process.env.NODE_ENV !== "production" &&
    (!process.env.UPSTASH_REDIS_REST_URL ||
      !process.env.UPSTASH_REDIS_REST_TOKEN)
  );
}
