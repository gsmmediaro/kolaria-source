import { beforeEach, describe, expect, mock, test } from "bun:test";

interface VerifyArgs {
  key: string;
  permissions?: string;
}

interface VerifyResult {
  data: {
    valid: boolean;
    code: string;
    identity?: { externalId: string };
  };
}

const valid = (): VerifyResult => ({
  data: { valid: true, code: "VALID", identity: { externalId: "org_1" } },
});

const verifyKey = mock(
  async (_args: VerifyArgs): Promise<VerifyResult> => valid()
);

mock.module("@/lib/api-keys/unkey", () => ({
  unkey: { keys: { verifyKey } },
}));

mock.module("@/lib/billing/subscription", () => ({
  assertGeoEntitlement: mock(async () => {}),
}));

mock.module("@notra/db/drizzle", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: () => ({ limit: async () => [] }) }),
      }),
    }),
  },
}));

const { POST } = await import("./route");

function request(body: unknown) {
  return new Request("http://kolaria.test/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer test_key",
    },
    body: JSON.stringify(body),
  });
}

const rpc = (method: string, params?: Record<string, unknown>) => ({
  jsonrpc: "2.0",
  id: 1,
  method,
  ...(params ? { params } : {}),
});

beforeEach(() => {
  verifyKey.mockClear();
  verifyKey.mockImplementation(async () => valid());
});

describe("POST /api/mcp", () => {
  test("rejects a batch larger than 20 requests", async () => {
    const response = await POST(
      request(Array.from({ length: 21 }, () => rpc("ping")))
    );

    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { code: number; message: string };
    };
    expect(body.error.code).toBe(-32600);
    expect(body.error.message).toBe("Batch too large (max 20)");
  });

  test("maps an unknown Unkey code to 401", async () => {
    verifyKey.mockImplementation(async () => ({
      data: { valid: false, code: "SOME_FUTURE_CODE" },
    }));

    const response = await POST(request(rpc("tools/list")));

    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: string }).error).toBe(
      "Invalid API key"
    );
  });

  test("maps RATE_LIMITED to 429", async () => {
    verifyKey.mockImplementation(async () => ({
      data: { valid: false, code: "RATE_LIMITED" },
    }));

    const response = await POST(request(rpc("tools/list")));

    expect(response.status).toBe(429);
    expect(((await response.json()) as { error: string }).error).toBe(
      "API key rate limit exceeded"
    );
  });

  test("accepts a legacy api.read key when the tool scope is missing", async () => {
    verifyKey.mockImplementation(async ({ permissions }: VerifyArgs) => {
      if (!permissions || permissions === "api.read") {
        return valid();
      }
      return { data: { valid: false, code: "INSUFFICIENT_PERMISSIONS" } };
    });

    const response = await POST(
      request(rpc("tools/call", { name: "list_projects", arguments: {} }))
    );

    expect(response.status).toBe(200);
    expect(verifyKey.mock.calls.map(([args]) => args.permissions)).toEqual([
      undefined,
      "projects.read",
      "api.read",
    ]);
    const body = (await response.json()) as {
      result: { content: { text: string }[] };
    };
    expect(body.result.content[0]?.text).toBe("[]");
  });
});
