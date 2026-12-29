import path from "node:path";

import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

function safeUrlPart(
  value: string | undefined,
  part: "hostname" | "protocol"
): string | undefined {
  try {
    if (!value) {
      return undefined;
    }
    const url = new URL(value);
    return part === "protocol" ? url.protocol.replace(":", "") : url.hostname;
  } catch {
    return undefined;
  }
}

const nextConfig: NextConfig = {
  // Only recognize page.dev.tsx/layout.dev.tsx in next dev; design-system
  // previews should not become routes or bundles in a production build.
  pageExtensions: [
    ...(process.env.NODE_ENV === "development" ? ["dev.tsx"] : []),
    "tsx",
    "ts",
    "jsx",
    "js",
  ],
  allowedDevOrigins: [safeUrlPart(process.env.APP_URL, "hostname")].filter(
    (v): v is string => Boolean(v)
  ),
  reactCompiler: true,
  // Cache Components hang page renders on workersd (runtime setTimeout()
  // impl warning, then the request never settles). No source uses
  // `use cache`/`cacheTag`/`cacheLife`, so gating off is a pure CF-runtime
  // workaround; the Railway build keeps the flags.
  ...(process.env.NEXTJS_ENV === "cloudflare"
    ? { cacheComponents: false, partialPrefetching: false }
    : { cacheComponents: true, partialPrefetching: true }),
  // OpenNext needs standalone output. Gate ONLY on NEXTJS_ENV=cloudflare so
  // the Railway Dockerfile build/start path is unchanged (no standalone).
  ...(process.env.NEXTJS_ENV === "cloudflare"
    ? { output: "standalone" as const }
    : {}),
  typescript: {
    ignoreBuildErrors: false,
  },
  compiler: {
    removeConsole:
      process.env.NODE_ENV === "production"
        ? { exclude: ["error", "warn"] }
        : false,
  },
  experimental: {
    serverActions: { allowedOrigins: ["kolaria.com", "www.kolaria.com"] },
    optimizePackageImports: [
      "@base-ui/react",
      "@hugeicons/core-free-icons",
      "@hugeicons/react",
      "cmdk",
      "date-fns",
      "echarts",
      "lucide-react",
      "motion/react",
      "nuqs",
      "recharts",
    ],
    hideLogsAfterAbort: true,
    instantInsights: {
      validationLevel: "manual-warning",
    },
  },
  turbopack: {
    root: path.resolve(__dirname, "../.."),
    // Cloudflare Workers cannot load sharp/resvg native bindings.
    // Use absolute stub paths: relative aliases were ignored by Turbopack for
    // monorepo imports (Instabox log: non-ecmascript placeable .node assets).
    resolveAlias: ((): Record<string, string> | undefined => {
      const sharpStub = path.resolve(__dirname, "cf-stubs/sharp.js");
      const resvgStub = path.resolve(__dirname, "cf-stubs/resvg.js");
      const resvgWorkerd = path.resolve(
        __dirname,
        "../../packages/ai/src/utils/resvg-workerd.ts"
      );
      if (process.env.NEXTJS_ENV === "cloudflare") {
        const shikiStub = path.resolve(__dirname, "cf-stubs/shiki.js");
        const shikiXfStub = path.resolve(
          __dirname,
          "cf-stubs/shikijs-transformers.js"
        );
        const shikiEmpty = path.resolve(__dirname, "cf-stubs/shikijs-empty.js");
        return {
          // Specifier used by packages/ai (Turbopack ignored #resvg).
          "@notra/ai/utils/resvg": resvgWorkerd,
          "#resvg": resvgWorkerd,
          sharp: sharpStub,
          "@img/sharp-linux-x64": sharpStub,
          "@img/sharp-linuxmusl-x64": sharpStub,
          "@resvg/resvg-js": resvgStub,
          "@resvg/resvg-js-linux-x64-gnu": resvgStub,
          "@resvg/resvg-js-linux-x64-musl": resvgStub,
          // Keep full Shiki language/theme graphs out of the Worker.
          shiki: shikiStub,
          "shiki/bundle/web": shikiStub,
          "shiki/bundle/full": shikiStub,
          "@shikijs/transformers": shikiXfStub,
          "@shikijs/langs": shikiEmpty,
          "@shikijs/themes": shikiEmpty,
          "@shikijs/core": shikiStub,
          "@shikijs/engine-oniguruma": shikiEmpty,
          "@shikijs/engine-javascript": shikiEmpty,
          prettier: path.resolve(__dirname, "cf-stubs/prettier.js"),
        };
      }
      if (process.env.RAILWAY_ENVIRONMENT) {
        return { sharp: sharpStub };
      }
      return undefined;
    })(),
  },
  transpilePackages: [
    "@notra/db",
    "@notra/geo-core",
    "@notra/ui",
    "@notra/email",
    "@notra/ai",
    "@notra/content-generation",
    "@notra/kiwi",
    "@notra/posthog",
    "@notra/utils",
    "@kolaria/geo",
    // These sit in Next's built-in opt-out-bundling list: marked `require()`
    // / `import()` external before resolve.alias can substitute stubs, so the
    // requests reach OpenNext's esbuild step unresolved (and real sharp then
    // crashes module init on workersd). transpilePackages skips the opt-out
    // check, so sharp falls through to the stub alias and ws/undici bundle
    // as real code — both are pure JS.
    ...(process.env.NEXTJS_ENV === "cloudflare"
      ? ["sharp", "ws", "undici"]
      : []),
  ],
  serverExternalPackages: [
    // Let Next.js remove the guarded import before devtools filesystem tracing.
    ...(process.env.NODE_ENV === "production" ? ["@ai-sdk/devtools"] : []),
    // Always externalize native addons. CF image PNG uses opaque require in
    // packages/ai resvg-binding so Turbopack never places .node into ESM.
    "@resvg/resvg-js",
    "@cursor/sdk",
    "@ai-sdk/code-mode",
    "run",
    ...(process.env.RAILWAY_ENVIRONMENT ||
    process.env.NEXTJS_ENV === "cloudflare"
      ? []
      : ["sharp"]),
    "critters",
    // CF cut2: keep Shiki/prettier out of the OpenNext handler; wrangler aliases
    // resolve them to tiny stubs so the Worker stays under the 64 MiB limit.
    ...(process.env.NEXTJS_ENV === "cloudflare"
      ? [
          "shiki",
          "@shikijs/langs",
          "@shikijs/themes",
          "@shikijs/core",
          "@shikijs/engine-oniguruma",
          "@shikijs/engine-javascript",
          "@shikijs/transformers",
          "@shikijs/vscode-textmate",
          "prettier",
        ]
      : []),
  ],
  skipTrailingSlashRedirect: true,
  async rewrites() {
    const posthogHost =
      process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";
    const posthogAssetsHost = posthogHost.replace(
      /^https:\/\/(us|eu)\.i\./,
      "https://$1-assets.i."
    );
    const posthogRewrites = [
      {
        source: "/ingest/static/:path*",
        destination: `${posthogAssetsHost}/static/:path*`,
      },
      {
        source: "/ingest/:path*",
        destination: `${posthogHost}/:path*`,
      },
    ];

    if (process.env.NODE_ENV === "production") {
      return posthogRewrites;
    }

    const agentUrl =
      process.env.EVE_ONBOARDING_AGENT_URL ?? "http://127.0.0.1:3100";
    return [
      ...posthogRewrites,
      {
        source: "/eve/v1/:path*",
        destination: `${agentUrl}/eve/v1/:path*`,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/home",
        destination: "https://www.kolaria.com/home",
        permanent: true,
      },
      {
        source: "/landing",
        destination: "https://www.kolaria.com/landing",
        permanent: true,
      },
      {
        source: "/:slug/settings",
        destination: "/:slug?settings=general",
        permanent: false,
      },
      {
        source: "/:slug/schedules",
        destination: "/:slug/automation/schedules",
        permanent: true,
      },
      {
        source: "/:slug/automation/schedule",
        destination: "/:slug/automation/schedules",
        permanent: true,
      },
      {
        source: "/:slug/logs",
        destination: "/:slug?settings=logs",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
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
        ],
      },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    dangerouslyAllowSVG: true,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    remotePatterns: [
      {
        protocol: "https",
        hostname: "logos.context.dev",
      },
      {
        protocol: "https",
        hostname: "cdn.usenotra.com",
      },
      {
        protocol: "https",
        hostname: "cdn.kolaria.com",
      },
      {
        protocol: "https",
        hostname: "www.google.com",
        pathname: "/s2/favicons",
      },
      {
        protocol: "https",
        hostname: "pbs.twimg.com",
      },
      {
        protocol: "https",
        hostname: "media.brand.dev",
      },
      {
        protocol: "https",
        hostname: "models.dev",
      },
      {
        protocol: "https",
        hostname: "**.r2.cloudflarestorage.com",
      },
      {
        protocol: "https",
        hostname: "**.r2.dev",
      },
      ...(() => {
        const hostname = safeUrlPart(
          process.env.CLOUDFLARE_PUBLIC_URL,
          "hostname"
        );
        const protocol = safeUrlPart(
          process.env.CLOUDFLARE_PUBLIC_URL,
          "protocol"
        );
        if (!hostname || (protocol !== "http" && protocol !== "https")) {
          return [];
        }
        const remote: { protocol: "http" | "https"; hostname: string } = {
          protocol,
          hostname,
        };
        return [remote];
      })(),
    ],
  },
};

function applyCloudflareNativeAliases(
  config: {
    resolve?: { alias?: Record<string, string | false | string[]> };
    plugins?: unknown[];
  },
  webpackModule?: {
    NormalModuleReplacementPlugin: new (
      pattern: RegExp,
      replacer: (resource: { request: string }) => void
    ) => unknown;
  },
  isServer?: boolean
) {
  if (process.env.NEXTJS_ENV !== "cloudflare") {
    return config;
  }
  config.resolve ??= {};
  const sharpStub = path.resolve(__dirname, "cf-stubs/sharp.js");
  const resvgStub = path.resolve(__dirname, "cf-stubs/resvg.js");
  if (isServer === false) {
    // Client build: keep only native-module stubs. The shiki/prettier family
    // must resolve to the real packages — webpack fails the build on named
    // imports the stubs do not export (Turbopack tolerates this; webpack does
    // not), and none of these are gated by the Worker size limit anyway.
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      sharp: sharpStub,
      "@resvg/resvg-js": resvgStub,
    };
    if (webpackModule) {
      config.plugins ??= [];
      for (const [pattern, target] of [
        [/^@resvg\/resvg-js.*/, resvgStub],
        [/^@img\//, sharpStub],
      ] as Array<[RegExp, string]>) {
        config.plugins.push(
          new webpackModule.NormalModuleReplacementPlugin(
            pattern,
            (resource: { request: string }) => {
              resource.request = target;
            }
          )
        );
      }
    }
    return config;
  }
  // Only native addons are aliased on the server compile. The shiki/prettier
  // family is covered by serverExternalPackages under NEXTJS_ENV=cloudflare,
  // and a file-target alias breaks their subpath specifiers (e.g.
  // `prettier/standalone` -> `prettier.js/standalone`) in any compile layer
  // where the externals hook does not fire first.
  config.resolve.alias = {
    ...(config.resolve.alias ?? {}),
    sharp: sharpStub,
    "@resvg/resvg-js": resvgStub,
    // workersd disallows `new Function`, so Ajv's codegen can never run in a
    // Worker. @bible-strong/avatar-core compiles its schema at module scope;
    // the stub only skips re-validation of the already-checked bundled JSON.
    "ajv/dist/2020.js$": path.resolve(__dirname, "cf-stubs/ajv-2020.js"),
  };
  if (webpackModule) {
    const redirects: Array<[RegExp, string]> = [
      [/^sharp(?:\/.*)?$/, sharpStub],
      [/^@resvg\/resvg-js.*/, resvgStub],
      [/^@img\//, sharpStub],
    ];
    config.plugins ??= [];
    for (const [pattern, target] of redirects) {
      config.plugins.push(
        new webpackModule.NormalModuleReplacementPlugin(
          pattern,
          (resource: { request: string }) => {
            resource.request = target;
          }
        )
      );
    }
  }
  return config;
}

const nextConfigWithCf = {
  ...nextConfig,
  webpack: (config: any, context: any) =>
    applyCloudflareNativeAliases(config, context?.webpack, context?.isServer),
};

// Local D1 smoke: `CF_D1_LOCAL=1 bun run dev` runs `next dev` against the
// local D1 from wrangler.preview.jsonc (miniflare platform proxy), so the
// app can be exercised on D1 without the Turbopack cf-build (which cannot
// resolve absolute-path aliases on Windows). Gated on the env flag so a
// plain `next dev` keeps the normal Postgres/Hyperdrive path.
if (process.env.CF_D1_LOCAL === "1") {
  void import("@opennextjs/cloudflare").then(
    ({ initOpenNextCloudflareForDev }) =>
      initOpenNextCloudflareForDev({ configPath: "wrangler.preview.jsonc" })
  );
}

// Pages CF builds skip the durable plugin so the dashboard Worker stays under
// the size gate. The dedicated workflows Worker sets CF_WORKFLOWS_WORKER=1 so
// withWorkflow still runs and emits /.well-known/workflow handlers.
export default process.env.NEXTJS_ENV === "cloudflare" &&
process.env.CF_WORKFLOWS_WORKER !== "1"
  ? nextConfigWithCf
  : withWorkflow(nextConfigWithCf);
