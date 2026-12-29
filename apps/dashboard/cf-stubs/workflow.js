/** Cloudflare preview stub: durable workflows no-op on the Worker. */
export class FatalError extends Error {
  constructor(message) {
    super(message);
    this.name = "FatalError";
  }
}

export async function sleep(_ms) {
  return undefined;
}

export function getWorkflowMetadata() {
  return { workflowRunId: "cf-stub", workflowName: "cf-stub" };
}

export function getStepMetadata() {
  return { stepId: "cf-stub", stepName: "cf-stub" };
}

export async function start(_workflow, _args) {
  return { runId: "cf-stub-run" };
}

export async function getRun(_id) {
  return null;
}

export function getWorld() {
  return {
    async getRuns() {
      return [];
    },
  };
}

export function parseStepName(name) {
  return String(name ?? "");
}

export function parseWorkflowName(name) {
  return String(name ?? "");
}

/** Identity Next.js plugin so withWorkflow is unused on CF. */
export function withWorkflow(config) {
  return config;
}

export default {
  FatalError,
  sleep,
  getWorkflowMetadata,
  getStepMetadata,
  start,
  getRun,
  getWorld,
  parseStepName,
  parseWorkflowName,
  withWorkflow,
};
