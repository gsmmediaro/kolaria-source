import { worldQstashHandlerPath } from "@/lib/workflows/world-qstash-demux";

/**
 * QStash single-URL demux for `@fantasticfour/world-upstash`.
 *
 * That world publishes every queue message to `QSTASH_TARGET_URL` with
 * `queueName` in the body. Workflow SDK mounts separate handlers at
 * `/.well-known/workflow/v1/flow` and `.../step`. This route forwards to the
 * matching handler on the same origin.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  let queueName: string | undefined;
  try {
    const parsed = JSON.parse(rawBody) as { queueName?: unknown };
    if (typeof parsed.queueName === "string") {
      queueName = parsed.queueName;
    }
  } catch {
    return new Response("Invalid JSON body", { status: 400 });
  }

  if (!queueName) {
    return new Response("Missing queueName", { status: 400 });
  }

  const pathname = worldQstashHandlerPath(queueName);
  if (!pathname) {
    return new Response("Invalid queueName", { status: 400 });
  }

  const target = new URL(pathname, request.url);
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");

  return fetch(target, {
    method: "POST",
    headers,
    body: rawBody,
    redirect: "manual",
  });
}
