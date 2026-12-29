const PUBLIC_HOSTS = new Set(["kolaria.com", "www.kolaria.com"]);

export default {
  async fetch(request, env) {
    const ORIGIN = env.APP_ORIGIN;
    if (!ORIGIN)
      return new Response("Legacy origin is not configured", { status: 503 });
    let incoming;
    try {
      incoming = new URL(request.url);
    } catch {
      return new Response("Bad request", { status: 400 });
    }

    let originUrl;
    try {
      originUrl = new URL(request.url);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    originUrl.hostname = ORIGIN;

    if (
      incoming.pathname === "/__upstash" ||
      incoming.pathname.startsWith("/__upstash/")
    ) {
      let count = 1;
      try {
        const body = await request.json();
        if (Array.isArray(body)) {
          count = body.length || 1;
        }
      } catch {
        count = 1;
      }
      return Response.json(
        Array.from({ length: count }, () => ({ result: [29, 30] }))
      );
    }

    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-Host", incoming.host);
    headers.set("X-Forwarded-Proto", "https");
    // Next rejects Server Actions when Origin is kolaria.com but Host is Railway.
    headers.set("Origin", `https://${ORIGIN}`);

    const originRequest = new Request(originUrl.toString(), {
      method: request.method,
      headers,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : request.body,
      redirect: "manual",
    });

    const response = await fetch(originRequest);
    const out = new Headers(response.headers);
    const location = out.get("Location");
    if (location) {
      try {
        const loc = new URL(location, originUrl);
        if (
          loc.hostname === ORIGIN ||
          loc.hostname.endsWith(".up.railway.app")
        ) {
          loc.hostname = PUBLIC_HOSTS.has(incoming.hostname)
            ? incoming.hostname
            : "kolaria.com";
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
  },
};
