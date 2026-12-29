/**
 * Map an Upstash world queueName to the Workflow SDK handler path.
 * Matches `@workflow/world` `parseQueueName` prefixes.
 */
const QUEUE_NAME_RE =
  /^(__(?:[a-z][a-z0-9]*_)?wkf_(workflow|step)_)(.+)$/;

export type WorldQstashHandlerKind = "flow" | "step";

export function worldQstashHandlerPath(
  queueName: string
): `/.well-known/workflow/v1/${WorldQstashHandlerKind}` | null {
  const match = QUEUE_NAME_RE.exec(queueName);
  if (!match) {
    return null;
  }
  const kind = match[2] === "step" ? "step" : "flow";
  return `/.well-known/workflow/v1/${kind}`;
}
