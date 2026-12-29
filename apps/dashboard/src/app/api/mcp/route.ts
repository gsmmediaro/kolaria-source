import {
  brandSettings,
  geoCompetitors,
  geoContentBriefs,
  geoPrompts,
  geoScans,
  posts,
  projects,
} from "@notra/db/schema";
import { LEGACY_API_READ_SCOPE } from "@notra/utils/api-scopes";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";

import { unkey } from "@/lib/api-keys/unkey";
import { assertGeoEntitlement } from "@/lib/billing/subscription";
import { db } from "@notra/db/drizzle";

const PROTOCOL_VERSION = "2025-06-18";
const SITE_ORIGIN =
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.APP_URL ??
  "https://kolaria.com";
const MAX_BATCH_SIZE = 20;
const SERVER_INFO = {
  name: "kolaria",
  title: "Kolaria",
  version: "1.0.0",
};
const INSTRUCTIONS =
  "Kolaria tracks how AI search engines mention a brand. Use these read-only tools to inspect a connected workspace's GEO projects, tracked prompts, competitors, scans, content briefs, and generated posts. All data is scoped to the organization owning the API key. Write operations, billing changes, and access to other workspaces are not possible.";

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;

function clampLimit(value: unknown): number {
  const limit = Number(value);
  if (!Number.isFinite(limit) || limit <= 0) {
    return DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), MAX_LIMIT);
}

function optionalProjectId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

const TOOLS = [
  {
    name: "list_projects",
    title: "List GEO projects",
    description:
      "List the AI-visibility (GEO) projects in this Kolaria workspace, including project id, name, and linked Search Console site.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_brand",
    title: "Get brand profile",
    description:
      "Get the workspace's brand profile: name, company, website URL, description, and language used for content generation.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_prompts",
    title: "List tracked prompts",
    description:
      "List the prompts Kolaria monitors across AI engines for a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "Filter by project id (from list_projects).",
        },
        enabled: {
          type: "boolean",
          description: "Only enabled (true) or disabled (false) prompts.",
        },
        limit: {
          type: "number",
          description: "Max rows, default 25, max 100.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_competitors",
    title: "List competitors",
    description:
      "List the competitors Kolaria benchmarks a project against in AI answers.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Filter by project id." },
        limit: { type: "number", description: "Max rows, default 25, max 100." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_scans",
    title: "List visibility scans",
    description:
      "List recent AI-visibility scan runs with status and timing for a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Filter by project id." },
        limit: { type: "number", description: "Max rows, default 25, max 100." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_briefs",
    title: "List content briefs",
    description:
      "List content briefs Kolaria generated from AI-visibility findings.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Filter by project id." },
        limit: { type: "number", description: "Max rows, default 25, max 100." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_content",
    title: "List generated content",
    description:
      "List generated posts and content pieces in the workspace with status and type.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max rows, default 25, max 100." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
] as const;

type ToolName = (typeof TOOLS)[number]["name"];

/**
 * Scope a key must carry to call each tool. Enforced on every `tools/call`;
 * a key with only the legacy `api.read` scope still passes (see
 * `isToolAuthorized`) so keys minted before per-resource scopes existed keep
 * working.
 */
const TOOL_SCOPES = {
  list_projects: "projects.read",
  get_brand: "brand-identities.read",
  list_prompts: "prompts.read",
  list_competitors: "competitors.read",
  list_scans: "scans.read",
  list_briefs: "briefs.read",
  list_content: "posts.read",
} as const satisfies Record<ToolName, string>;

function isToolName(value: unknown): value is ToolName {
  return TOOLS.some((tool) => tool.name === value);
}

/**
 * Unkey's verification codes mapped onto answers a client can act on. Kept in
 * sync with `UNKEY_AUTH_FAILURES` in `apps/api/src/middleware/auth.ts`; the two
 * apps are deployed separately, so the table is replicated rather than shared.
 * Unknown codes (Unkey's `Code` enum is open) fall back to the generic answer
 * instead of leaking the raw code.
 */
const UNKEY_AUTH_FAILURES: Record<
  string,
  { error: string; status: 401 | 403 | 429 }
> = {
  DISABLED: { error: "Invalid API key", status: 401 },
  EXPIRED: { error: "Invalid API key", status: 401 },
  FORBIDDEN: { error: "Forbidden", status: 403 },
  INSUFFICIENT_PERMISSIONS: { error: "Forbidden", status: 403 },
  NOT_FOUND: { error: "Invalid API key", status: 401 },
  RATE_LIMITED: { error: "API key rate limit exceeded", status: 429 },
  USAGE_EXCEEDED: { error: "API key usage limit exceeded", status: 429 },
};

const DEFAULT_UNKEY_AUTH_FAILURE = {
  error: "Invalid API key",
  status: 401,
} as const;

interface AuthContext {
  key: string;
  organizationId: string;
}

async function isToolAuthorized(
  key: string,
  name: ToolName
): Promise<boolean> {
  if (!unkey) {
    return false;
  }

  let result = await unkey.keys.verifyKey({
    key,
    permissions: TOOL_SCOPES[name],
  });

  // Legacy keys carry `api.read` instead of per-resource scopes; mirror the
  // `legacyPermissions` loop in `apps/api/src/middleware/auth.ts`.
  if (!result.data.valid && result.data.code === "INSUFFICIENT_PERMISSIONS") {
    result = await unkey.keys.verifyKey({
      key,
      permissions: LEGACY_API_READ_SCOPE,
    });
  }

  return result.data.valid;
}

async function runTool(
  organizationId: string,
  name: ToolName,
  args: Record<string, unknown>
): Promise<unknown> {
  const limit = clampLimit(args.limit);
  const projectId = args.projectId;

  switch (name) {
    case "list_projects": {
      return await db
        .select({
          id: projects.id,
          name: projects.name,
          gscSiteUrl: projects.gscSiteUrl,
          isSample: projects.isSample,
          createdAt: projects.createdAt,
        })
        .from(projects)
        .where(eq(projects.organizationId, organizationId))
        .orderBy(desc(projects.createdAt))
        .limit(limit);
    }
    case "get_brand": {
      const rows = await db
        .select({
          id: brandSettings.id,
          name: brandSettings.name,
          companyName: brandSettings.companyName,
          websiteUrl: brandSettings.websiteUrl,
          companyDescription: brandSettings.companyDescription,
          language: brandSettings.language,
          isDefault: brandSettings.isDefault,
        })
        .from(brandSettings)
        .where(eq(brandSettings.organizationId, organizationId))
        .orderBy(desc(brandSettings.isDefault), desc(brandSettings.createdAt))
        .limit(10);
      return rows;
    }
    case "list_prompts": {
      const filters: SQL[] = [eq(geoPrompts.organizationId, organizationId)];
      const pid = optionalProjectId(projectId);
      if (pid) {
        filters.push(eq(geoPrompts.projectId, pid));
      }
      if (typeof args.enabled === "boolean") {
        filters.push(eq(geoPrompts.enabled, args.enabled));
      }
      return await db
        .select({
          id: geoPrompts.id,
          projectId: geoPrompts.projectId,
          title: geoPrompts.title,
          prompt: geoPrompts.prompt,
          tags: geoPrompts.tags,
          enabled: geoPrompts.enabled,
          createdAt: geoPrompts.createdAt,
        })
        .from(geoPrompts)
        .where(and(...filters))
        .orderBy(desc(geoPrompts.createdAt))
        .limit(limit);
    }
    case "list_competitors": {
      return await db
        .select({
          id: geoCompetitors.id,
          projectId: geoCompetitors.projectId,
          name: geoCompetitors.name,
          domain: geoCompetitors.domain,
          kind: geoCompetitors.kind,
        })
        .from(geoCompetitors)
        .where(
          and(
            eq(geoCompetitors.organizationId, organizationId),
            ...(optionalProjectId(projectId)
              ? [eq(geoCompetitors.projectId, optionalProjectId(projectId) as string)]
              : [])
          )
        )
        .orderBy(desc(geoCompetitors.createdAt))
        .limit(limit);
    }
    case "list_scans": {
      return await db
        .select({
          id: geoScans.id,
          projectId: geoScans.projectId,
          status: geoScans.status,
          plan: geoScans.plan,
          errorCode: geoScans.errorCode,
          startedAt: geoScans.startedAt,
          finishedAt: geoScans.finishedAt,
          createdAt: geoScans.createdAt,
        })
        .from(geoScans)
        .where(
          and(
            eq(geoScans.organizationId, organizationId),
            ...(optionalProjectId(projectId)
              ? [eq(geoScans.projectId, optionalProjectId(projectId) as string)]
              : [])
          )
        )
        .orderBy(desc(geoScans.createdAt))
        .limit(limit);
    }
    case "list_briefs": {
      return await db
        .select({
          id: geoContentBriefs.id,
          projectId: geoContentBriefs.projectId,
          topic: geoContentBriefs.topic,
          status: geoContentBriefs.status,
          createdAt: geoContentBriefs.createdAt,
        })
        .from(geoContentBriefs)
        .where(
          and(
            eq(geoContentBriefs.organizationId, organizationId),
            ...(optionalProjectId(projectId)
              ? [eq(geoContentBriefs.projectId, optionalProjectId(projectId) as string)]
              : [])
          )
        )
        .orderBy(desc(geoContentBriefs.createdAt))
        .limit(limit);
    }
    case "list_content": {
      return await db
        .select({
          id: posts.id,
          title: posts.title,
          slug: posts.slug,
          status: posts.status,
          contentType: posts.contentType,
          createdAt: posts.createdAt,
        })
        .from(posts)
        .where(eq(posts.organizationId, organizationId))
        .orderBy(desc(posts.createdAt))
        .limit(limit);
    }
    default: {
      throw new Error(`Unknown tool: ${name}`);
    }
  }
}

async function authenticate(
  req: Request
): Promise<AuthContext | NextResponse> {
  if (!unkey) {
    return NextResponse.json(
      { error: "MCP authentication unavailable" },
      { status: 503 }
    );
  }

  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const key = match?.[1]?.trim();
  if (!key) {
    return NextResponse.json(
      { error: "Missing API key", recovery: "Send Authorization: Bearer <KOLARIA_API_KEY>" },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": `Bearer resource_metadata="${SITE_ORIGIN}/.well-known/oauth-protected-resource"`,
        },
      }
    );
  }

  let organizationId: string | undefined;
  try {
    const result = await unkey.keys.verifyKey({ key });
    if (!result.data.valid) {
      const failure =
        UNKEY_AUTH_FAILURES[result.data.code] ?? DEFAULT_UNKEY_AUTH_FAILURE;
      return NextResponse.json({ error: failure.error }, { status: failure.status });
    }
    organizationId = result.data.identity?.externalId;
  } catch {
    return NextResponse.json(
      { error: "Authentication service unavailable" },
      { status: 503 }
    );
  }

  if (!organizationId) {
    return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  }

  // Fail closed: an entitlement lookup we cannot complete denies the request.
  try {
    await assertGeoEntitlement(organizationId);
  } catch (error) {
    if (error instanceof ORPCError && error.code === "PAYMENT_REQUIRED") {
      return NextResponse.json(
        { error: "This endpoint requires the GEO plan" },
        { status: 402 }
      );
    }
    return NextResponse.json(
      { error: "Entitlement check unavailable" },
      { status: 503 }
    );
  }

  return { key, organizationId };
}

function toolResult(data: unknown) {
  return {
    content: [
      {
        type: "text",
        text: typeof data === "string" ? data : JSON.stringify(data, null, 2),
      },
    ],
  };
}

function toolError(message: string) {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

async function handleRpc(
  rpc: JsonRpcRequest,
  organizationId: string
): Promise<unknown | null> {
  const method = rpc.method ?? "";

  if (method.startsWith("notifications/")) {
    return null;
  }

  switch (method) {
    case "initialize":
      return {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call": {
      const params = rpc.params ?? {};
      const name = params.name as ToolName;
      const args = (params.arguments ?? {}) as Record<string, unknown>;
      if (!isToolName(name)) {
        return toolError(`Unknown tool: ${String(params.name)}`);
      }
      try {
        return toolResult(await runTool(organizationId, name, args));
      } catch (error) {
        // The client gets a correlation id, never the underlying message:
        // tool errors carry driver and schema text we do not want to leak.
        const ref = crypto.randomUUID();
        console.error(`[mcp] tool ${name} failed (ref ${ref})`, error);
        return toolError(`Tool execution failed (ref ${ref})`);
      }
    }
    default:
      return {
        __error: true,
        code: -32601,
        message: `Method not found: ${method}`,
      };
  }
}

export async function POST(req: Request) {
  const auth = await authenticate(req);
  if (auth instanceof NextResponse) {
    return auth;
  }
  const { key, organizationId } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      { status: 400 }
    );
  }

  if (Array.isArray(body) && body.length > MAX_BATCH_SIZE) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: `Batch too large (max ${MAX_BATCH_SIZE})`,
        },
      },
      { status: 400 }
    );
  }

  const requests = Array.isArray(body) ? body : [body];
  const responses: unknown[] = [];

  for (const item of requests) {
    const rpc = (item ?? {}) as JsonRpcRequest;
    // Scope check before dispatch; a denied call aborts the whole POST rather
    // than returning a partial batch that hides the 403.
    if (rpc.method === "tools/call") {
      const name = (rpc.params ?? {}).name;
      if (isToolName(name) && !(await isToolAuthorized(key, name))) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
    const result = await handleRpc(rpc, organizationId);
    if (result === null) {
      continue;
    }
    if (
      typeof result === "object" &&
      result !== null &&
      "__error" in result
    ) {
      const err = result as unknown as { code: number; message: string };
      responses.push({
        jsonrpc: "2.0",
        id: rpc.id ?? null,
        error: { code: err.code, message: err.message },
      });
      continue;
    }
    responses.push({ jsonrpc: "2.0", id: rpc.id ?? null, result });
  }

  if (responses.length === 0) {
    return new NextResponse(null, { status: 202 });
  }

  const payload = Array.isArray(body) ? responses : responses[0];
  return NextResponse.json(payload);
}

export function GET() {
  return NextResponse.json(
    { error: "SSE streaming is not supported; POST JSON-RPC requests only." },
    { status: 405 }
  );
}

export function DELETE() {
  return new NextResponse(null, { status: 405 });
}
