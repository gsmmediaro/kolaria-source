import { describe, expect, test } from "bun:test";

import { worldQstashHandlerPath } from "./world-qstash-demux";

describe("worldQstashHandlerPath", () => {
  test("maps workflow queue to flow handler", () => {
    expect(worldQstashHandlerPath("__wkf_workflow_myrun")).toBe(
      "/.well-known/workflow/v1/flow"
    );
  });

  test("maps step queue to step handler", () => {
    expect(worldQstashHandlerPath("__wkf_step_mystep")).toBe(
      "/.well-known/workflow/v1/step"
    );
  });

  test("accepts namespaced queue prefixes", () => {
    expect(worldQstashHandlerPath("__custom_wkf_workflow_run1")).toBe(
      "/.well-known/workflow/v1/flow"
    );
    expect(worldQstashHandlerPath("__custom_wkf_step_step1")).toBe(
      "/.well-known/workflow/v1/step"
    );
  });

  test("rejects invalid queue names", () => {
    expect(worldQstashHandlerPath("")).toBeNull();
    expect(worldQstashHandlerPath("not-a-queue")).toBeNull();
    expect(worldQstashHandlerPath("__wkf_other_x")).toBeNull();
  });
});
