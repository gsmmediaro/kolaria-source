import { describe, expect, it } from "bun:test";

import {
  checksum,
  copyTable,
  sqlLiteral,
  toSqlite,
  toSqliteTyped,
} from "./copy-pg-to-d1";

describe("toSqlite transform", () => {
  it("maps pg types to sqlite storage forms", () => {
    expect(toSqlite(null)).toBe(null);
    expect(toSqlite(new Date(1_700_000_000_000))).toBe(1_700_000_000_000);
    expect(toSqlite(true)).toBe(1);
    expect(toSqlite(false)).toBe(0);
    expect(toSqlite(["a", "b"])).toBe('["a","b"]');
    expect(toSqlite({ k: 1 })).toBe('{"k":1}');
    expect(toSqlite(10n)).toBe(10);
    expect(toSqlite("plain")).toBe("plain");
    expect(toSqlite(42)).toBe(42);
  });
});

describe("toSqliteTyped transform (JSONL / row_to_json source)", () => {
  it("parses naive timestamps as UTC epoch-ms like node-postgres", () => {
    expect(
      toSqliteTyped("2026-11-20T10:00:00", "timestamp without time zone")
    ).toBe(new Date("2026-11-20T10:00:00Z").getTime());
  });
  it("parses zoned timestamps directly", () => {
    const iso = "2026-11-20T10:00:00+02:00";
    expect(toSqliteTyped(iso, "timestamp with time zone")).toBe(
      Date.parse(iso)
    );
  });
  it("maps booleans to 0/1", () => {
    expect(toSqliteTyped(true, "boolean")).toBe(1);
    expect(toSqliteTyped(false, "boolean")).toBe(0);
  });
  it("stringifies jsonb and arrays", () => {
    expect(toSqliteTyped({ k: 1 }, "jsonb")).toBe('{"k":1}');
    expect(toSqliteTyped(["a", "b"], "ARRAY")).toBe('["a","b"]');
  });
  it("passes enums, text, integers and reals through", () => {
    expect(toSqliteTyped("draft", "USER-DEFINED")).toBe("draft");
    expect(toSqliteTyped("plain", "text")).toBe("plain");
    expect(toSqliteTyped(42, "integer")).toBe(42);
    expect(toSqliteTyped(0.5, "real")).toBe(0.5);
  });
});

describe("sqlLiteral", () => {
  it("renders nulls, numbers and escaped strings", () => {
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(42)).toBe("42");
    expect(sqlLiteral(0.5)).toBe("0.5");
    expect(sqlLiteral("it's")).toBe("'it''s'");
    expect(sqlLiteral('{"k":1}')).toBe(`'{"k":1}'`);
  });
});

describe("checksum", () => {
  it("is order-independent over rows", () => {
    const a = [
      { id: "1", v: 2 },
      { id: "2", v: 3 },
    ];
    const b = [
      { id: "2", v: 3 },
      { id: "1", v: 2 },
    ];
    expect(checksum(a)).toBe(checksum(b));
  });
  it("changes when content changes", () => {
    expect(checksum([{ id: "1" }])).not.toBe(checksum([{ id: "2" }]));
  });
  it("scales to large row sets (64-bit masked)", () => {
    // Regression: the unmasked BigInt grew one bit per char and OOMed at
    // ~20k rows; masking keeps each step 64-bit.
    const rows = Array.from({ length: 30_000 }, (_, i) => ({
      id: `row-${i}`,
      payload: `value-${i}-${"x".repeat(200)}`,
    }));
    expect(checksum(rows)).toMatch(/^[0-9a-f]{1,16}$/);
  });
});

describe("copyTable", () => {
  it("reads, transforms, inserts and reports ok", async () => {
    const source = {
      query: async () => ({
        rows: [
          { id: "a", created_at: new Date(1000), flag: true, tags: ["x"] },
          { id: "b", created_at: new Date(2000), flag: false, tags: null },
        ],
      }),
    };
    const captured: Record<string, unknown>[] = [];
    const report = await copyTable(source, "t", async (_t, rows) => {
      captured.push(...rows);
      return rows.length;
    });
    expect(report.ok).toBe(true);
    expect(report.rows).toBe(2);
    expect(report.inserted).toBe(2);
    expect(captured[0]).toEqual({
      id: "a",
      created_at: 1000,
      flag: 1,
      tags: '["x"]',
    });
  });

  it("reports error instead of throwing", async () => {
    const source = {
      query: async () => {
        throw new Error("no such table");
      },
    };
    const report = await copyTable(source, "missing", async () => 0);
    expect(report.ok).toBe(false);
    expect(report.error).toContain("no such table");
  });
});
