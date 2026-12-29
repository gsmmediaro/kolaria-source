// Front router for kolaria.com. Replaces scripts/kolaria-front.mjs (the
// in-Railway loopback reverse proxy) with a Workers-side equivalent that can
// send marketing paths to the web Worker and everything else to the app
// Worker, while keeping the Railway origin reachable as a one-step rollback.

const PUBLIC_HOSTS = new Set(["kolaria.com", "www.kolaria.com"]);

// Mirrors WEB_EXACT + WEB_PREFIX in scripts/kolaria-front.mjs.
const WEB_EXACT = new Set([
  "/",
  "/about",
  "/agent",
  "/brand",
  "/contact",
  "/contributors",
  "/home",
  "/landing",
  "/pricing",
  "/privacy",
  "/terms",
  "/legal",
  "/favicon.svg",
  "/robots.txt",
  "/sitemap.xml",
  "/rss.xml",
  "/schema-map.xml",
  "/logo.svg",
  "/logo-dark.svg",
  "/og-image.png",
  "/demo.webp",
  "/demo-dark.webp",
]);

const WEB_PREFIX = [
  "/blog",
  "/changelog",
  "/features",
  "/legal",
  "/logos",
  "/marketing",
  "/og",
  "/testimonials",
  "/fonts",
  "/md",
  "/mcp",
  "/developers",
  "/docs",
  "/site",
  "/.well-known",
];

// Workflow SDK + QStash wakes must not hit marketing (.well-known is a WEB_PREFIX).
function isWorkflowPath(pathname) {
  return (
    pathname === "/.well-known/workflow" ||
    pathname.startsWith("/.well-known/workflow/") ||
    pathname === "/api/workflows" ||
    pathname.startsWith("/api/workflows/") ||
    pathname === "/api/internal/workflows" ||
    pathname.startsWith("/api/internal/workflows/")
  );
}

function isWebPath(pathname) {
  if (WEB_EXACT.has(pathname)) {
    return true;
  }
  return WEB_PREFIX.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function refererPath(header) {
  if (!header) {
    return "";
  }
  try {
    return new URL(header).pathname;
  } catch {
    return "";
  }
}

// Carved OpenNext named functions (CF_WORKER_SPLIT): these route groups are
// served by dedicated preview Workers, bound by service binding when present.
// When the binding is absent the group falls through to the app upstream,
// which still serves it (Railway) — the carve is invisible until deployed.
const SPLIT_ROUTES = [
  ["onboarding", /^\/onboarding(?:\/|$)/],
  ["rpc", /^\/rpc(?:\/|$)/],
  [
    "workflows",
    /^\/(?:\.well-known\/workflow|api\/(?:internal\/)?workflows)(?:\/|$)/,
  ],
  [
    "chat",
    /^\/api\/organizations\/[^/]+\/(?:chat|content\/[^/]+\/chat|dashboard-agent\/chat)(?:\/|$)/,
  ],
  // api must stay last: /api/workflows* and the chat paths match their own
  // patterns above; everything else under /api goes to the api worker.
  ["api", /^\/api(?:\/|$)/],
];

const SPLIT_BINDINGS = {
  rpc: "RPC_WORKER",
  chat: "CHAT_WORKER",
  workflows: "WORKFLOWS_WORKER",
  onboarding: "ONBOARDING_WORKER",
  api: "API_WORKER",
};

function splitUpstream(pathname) {
  for (const [name, re] of SPLIT_ROUTES) {
    if (re.test(pathname)) {
      return name;
    }
  }
  return null;
}

// Same routing rule as kolaria-front.mjs routeRequest.
function routeRequest(pathname, refPath) {
  if (isWorkflowPath(pathname)) {
    // Keep upstream app so CF_WORKER_SPLIT binding path applies;
    // must run before isWebPath because WEB_PREFIX includes /.well-known.
    return { upstream: "app", path: pathname };
  }
  if (pathname === "/site" || pathname.startsWith("/site/")) {
    return { upstream: "web", path: pathname.slice("/site".length) || "/" };
  }
  if (pathname.startsWith("/_next") && refPath && isWebPath(refPath)) {
    return { upstream: "web", path: pathname };
  }
  if (isWebPath(pathname)) {
    return { upstream: "web", path: pathname };
  }
  return { upstream: "app", path: pathname };
}

export default {
  async fetch(request, env) {
    let incoming;
    try {
      incoming = new URL(request.url);
    } catch {
      return new Response("Bad request", { status: 400 });
    }

    // ROUTE_MODE lets a single toggle send everything back to the Railway
    // origin (rollback) without redeploying route tables.
    const routeMode = env.ROUTE_MODE || "cf";
    if (routeMode === "railway") {
      return env.FALLBACK_ORIGIN
        ? proxyTo(request, env.FALLBACK_ORIGIN, incoming)
        : new Response("Fallback origin is not configured", { status: 503 });
    }

    // Mirrors the two paths kolaria-front.mjs serves in-process instead of
    // proxying: a literal .well-known folder inside app/ poisons the Next
    // route manifest, so they cannot live in either Next app.
    //
    // OpenAI Apps domain verification token.
    if (incoming.pathname === "/.well-known/openai-apps-challenge") {
      const token = env.OPENAI_APPS_CHALLENGE_TOKEN;
      if (!token) {
        return new Response("Not configured", {
          status: 404,
          headers: { "content-type": "text/plain" },
        });
      }
      return new Response(token, {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    // RFC 9728 protected-resource metadata for MCP auth discovery. Only
    // advertises an auth server when OAUTH_ISSUER_URL is configured: /api/mcp
    // accepts Unkey API keys today, so naming a server that cannot issue an
    // accepted token is worse than omitting the field.
    if (incoming.pathname === "/.well-known/oauth-protected-resource") {
      const siteOrigin = env.SITE_URL || env.APP_URL || "https://kolaria.com";
      const oauthIssuer = env.OAUTH_ISSUER_URL;
      return new Response(
        JSON.stringify({
          resource: `${siteOrigin}/api/mcp`,
          ...(oauthIssuer ? { authorization_servers: [oauthIssuer] } : {}),
          bearer_methods_supported: ["header"],
        }),
        {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        }
      );
    }

    const routed = routeRequest(
      incoming.pathname,
      refererPath(
        request.headers.get("referer") || request.headers.get("referrer")
      )
    );

    // Prefer a Workers service binding for the web origin: direct fetches to a
    // *.workers.dev hostname from a Worker on the same account hit error 1042.
    if (routed.upstream === "web" && env.WEB_WORKER) {
      const target = new URL(request.url);
      if (routed.path !== undefined) {
        target.pathname = routed.path;
      }
      const bound = new Request(target.toString(), request);
      const res = await env.WEB_WORKER.fetch(bound);
      return rewriteLocation(res, incoming.hostname);
    }

    // Carved OpenNext functions first: when CF_WORKER_SPLIT deploys a named
    // worker for a route group, its service binding wins over the app
    // upstream. Missing bindings fall through to DASHBOARD_WORKER/APP_ORIGIN,
    // so a partial split keeps working.
    if (routed.upstream === "app") {
      const group = splitUpstream(incoming.pathname);
      const binding = group ? env[SPLIT_BINDINGS[group]] : undefined;
      if (binding) {
        const target = new URL(request.url);
        const bound = new Request(target.toString(), request);
        const res = await binding.fetch(bound);
        return rewriteLocation(res, incoming.hostname);
      }
    }

    // App upstream prefers a Workers service binding once the dashboard
    // worker exists (same 1042 reason as WEB_WORKER); until then APP_ORIGIN
    // points at the Railway origin.
    if (routed.upstream === "app" && env.DASHBOARD_WORKER) {
      const target = new URL(request.url);
      if (routed.path !== undefined) {
        target.pathname = routed.path;
      }
      const bound = new Request(target.toString(), request);
      const res = await env.DASHBOARD_WORKER.fetch(bound);
      return rewriteLocation(res, incoming.hostname);
    }

    const origin =
      routed.upstream === "web"
        ? env.WEB_ORIGIN || env.FALLBACK_ORIGIN
        : env.APP_ORIGIN || env.FALLBACK_ORIGIN;
    if (!origin)
      return new Response("Service is temporarily unavailable", {
        status: 503,
      });
    const res = await proxyTo(request, origin, incoming, routed.path);
    return rewriteLocation(res, incoming.hostname, origin);
  },
};

// Redirect `Location` headers that point back at an internal origin so they use
// the public hostname instead.
function rewriteLocation(response, publicHost, originHost) {
  const out = new Headers(response.headers);
  const location = out.get("Location");
  if (location) {
    try {
      const loc = new URL(location, `https://${publicHost}`);
      const internal =
        (originHost && loc.hostname === originHost) ||
        loc.hostname.endsWith(".workers.dev") ||
        loc.hostname.endsWith(".up.railway.app");
      if (internal) {
        loc.hostname = PUBLIC_HOSTS.has(publicHost)
          ? publicHost
          : "kolaria.com";
        loc.protocol = "https:";
        out.set("Location", loc.toString());
      }
    } catch {
      // keep original Location
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: out,
  });
}

async function proxyTo(request, originHost, incoming, overridePath) {
  const target = new URL(request.url);
  target.hostname = originHost;
  target.protocol = "https:";
  if (overridePath !== undefined) {
    target.pathname = overridePath;
  }

  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Host", incoming.host);
  headers.set("X-Forwarded-Proto", "https");
  // Match cf-proxy: Next rejects Server Actions when Origin mismatches Host.
  headers.set("Origin", `https://${originHost}`);

  const originRequest = new Request(target.toString(), {
    method: request.method,
    headers,
    body:
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : request.body,
    redirect: "manual",
  });

  return await fetch(originRequest);
}
