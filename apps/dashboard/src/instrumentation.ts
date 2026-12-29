import type { Instrumentation } from "next";

// Thin shell: instrumentation impl is Node-only (evlog uses node:process).
// On Cloudflare Workers (NEXTJS_ENV=cloudflare) the hook is a no-op —
// the impl module is never imported so node builtins are never resolved.
const isNodeRuntime =
  process.env.NEXT_RUNTIME === "nodejs" &&
  process.env.NEXTJS_ENV !== "cloudflare";

export async function register() {
  // D1 binding lives in module state; proxy.ts (middleware context) and route
  // handlers (nodejs context) are separate module graphs under `next dev`, so
  // the binding must be installed here too for `import { db }` consumers.
  // In the OpenNext worker both contexts share one isolate, so a second call
  // is a harmless no-op. Without env.DB this is a no-op everywhere.
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    const binding = (env as { DB?: unknown }).DB;
    if (binding) {
      const { setD1Binding } = await import("@notra/db/drizzle");
      setD1Binding(binding as never);
    }
  } catch {
    // Not on Cloudflare (local Node/Railway): DATABASE_URL path stays.
  }
  if (isNodeRuntime) {
    const impl = await import("./instrumentation.impl");
    await impl.register();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context
) => {
  if (!isNodeRuntime) {
    return;
  }
  const impl = await import("./instrumentation.impl");
  const normalizedError =
    error instanceof Error ? error : new Error(String(error));
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === "string") headers[name] = value;
    else if (Array.isArray(value)) headers[name] = value.join(", ");
  }
  return impl.onRequestError(
    normalizedError,
    { ...request, headers },
    { ...context, renderSource: context.renderSource ?? "unknown" }
  );
};
