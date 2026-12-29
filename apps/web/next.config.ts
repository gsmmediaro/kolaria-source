import path from "node:path";

import { withDualmark } from "@dualmark/nextjs";
import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

import { SHOWCASE_COMPANIES } from "./src/utils/showcase";
import { SOCIAL_LINKS } from "./src/utils/social-links";
import { APP_URL, SITE_URL } from "./src/utils/urls";

const SHOWCASE_COMPANY_SLUGS = SHOWCASE_COMPANIES.map(
  (company) => company.slug
);

const DASHBOARD_SESSION_ORIGIN =
  process.env.NODE_ENV === "development" ? "http://localhost:3000" : APP_URL;

const isCloudflare = process.env.NEXTJS_ENV === "cloudflare";

const nextConfig: NextConfig = {
  assetPrefix: process.env.NODE_ENV === "production" ? "/site" : undefined,
  reactCompiler: true,
  // OpenNext needs standalone output. Gate ONLY on NEXTJS_ENV=cloudflare so
  // the Railway Dockerfile build/start path is unchanged (no standalone).
  ...(isCloudflare
    ? {
        output: "standalone" as const,
        // Keep the @swc/@rspack/.node native chain out of the standalone
        // node_modules the OpenNext handler bundles from.
        outputFileTracingExcludes: {
          "*": ["**/@swc/**", "**/@rspack/**", "**/lightningcss*/**"],
        },
      }
    : {}),
  turbopack: {
    root: path.resolve(__dirname, "../.."),
    // Cloudflare Workers cannot load sharp native bindings; its only use is
    // a build-time placeholder script. Marking it false makes Turbopack
    // treat it as an empty module so the traced routes emit no edge into
    // the @swc/@rspack/.node native chain.
    resolveAlias: isCloudflare ? { sharp: false } : undefined,
  },
  transpilePackages: [
    "@notra/ui",
    "@notra/email",
    "@notra/kiwi",
    "@scritto/react",
    "@scritto/core",
  ],
  serverExternalPackages: isCloudflare
    ? // On CF the resolveAlias above points sharp at an empty module; keeping
      // it external would leave a real require() that drags the
      // @swc/@rspack/.node native chain into the OpenNext handler bundle.
      ["sharp"]
    : undefined,
  outputFileTracingIncludes: {
    "/blog/**/opengraph-image*": [
      "./public/blog/authors/**/*",
      "./public/blog/og-dither.png",
    ],
  },
  redirects: async () => [
    ...SHOWCASE_COMPANY_SLUGS.map((slug) => ({
      source: `/showcase/${slug}`,
      destination: `/changelog/${slug}`,
      permanent: true,
    })),
    {
      source: "/showcase/:name/:slug",
      destination: "/changelog/:name/:slug",
      permanent: true,
    },
    {
      source: "/showcase",
      destination: "/changelog",
      permanent: true,
    },
    {
      source: "/founder-chat",
      destination: "/contact",
      permanent: false,
    },
    {
      source: "/founder-call",
      destination: "/contact",
      permanent: true,
    },
    {
      source: "/branding",
      destination: "/brand",
      permanent: true,
    },
    {
      source: "/merch",
      destination: "/free-hat",
      permanent: true,
    },
    {
      source: "/discord",
      destination: SOCIAL_LINKS.discord,
      permanent: false,
    },
    {
      source: "/x",
      destination: SOCIAL_LINKS.x,
      permanent: false,
    },
    {
      source: "/linkedin",
      destination: SOCIAL_LINKS.linkedin,
      permanent: false,
    },
    {
      source: "/github",
      destination: "/legal",
      permanent: false,
    },
    {
      source: "/reddit",
      destination: SOCIAL_LINKS.reddit,
      permanent: false,
    },
  ],
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        {
          key: "X-Content-Type-Options",
          value: "nosniff",
        },
        {
          key: "X-Frame-Options",
          value: "DENY",
        },
        {
          key: "Referrer-Policy",
          value: "strict-origin-when-cross-origin",
        },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
        {
          key: "X-DNS-Prefetch-Control",
          value: "on",
        },
        {
          key: "Content-Security-Policy",
          value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' 'unsafe-eval' databuddy.cc *.databuddy.cc https://challenges.cloudflare.com",
            "style-src 'self' 'unsafe-inline'",
            "font-src 'self'",
            "img-src 'self' data: blob: databuddy.cc *.databuddy.cc avatars.githubusercontent.com cdn.contentport.io media.brand.dev *.r2.dev cdn.usenotra.com cdn.kolaria.com pbs.twimg.com abs.twimg.com",
            `connect-src 'self' databuddy.cc *.databuddy.cc *.inth.app *.c15t.com *.c15t.dev ${DASHBOARD_SESSION_ORIGIN}`,
            "frame-src https://challenges.cloudflare.com",
            "frame-ancestors 'none'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "upgrade-insecure-requests",
          ].join("; "),
        },
      ],
    },
  ],
  images: {
    formats: ["image/avif", "image/webp"],
    dangerouslyAllowSVG: true,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    remotePatterns: [
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
      {
        protocol: "https",
        hostname: "cdn.contentport.io",
      },
      {
        protocol: "https",
        hostname: "media.brand.dev",
      },
      {
        protocol: "https",
        hostname: "**.r2.dev",
      },
      {
        protocol: "https",
        hostname: "cdn.usenotra.com",
      },
      {
        protocol: "https",
        hostname: "cdn.kolaria.com",
      },
    ],
  },
};

const withMDX = createMDX();

export default withDualmark(withMDX(nextConfig), {
  siteUrl: SITE_URL,
});
