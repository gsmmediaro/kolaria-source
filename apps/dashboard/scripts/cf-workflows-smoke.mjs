#!/usr/bin/env bun
/**
 * Preview smoke for the dedicated workflows Worker.
 *
 * 1) Demux: POST /api/workflows/world-qstash with sample queueNames.
 *    Expects the handler to accept the body and forward to flow/step
 *    (2xx from demux, or 401/500 from the upstream handler once signed).
 * 2) Optional: POST /api/internal/workflows/geo-scan with
 *    INTERNAL_WORKFLOW_SECRET when SMOKE_GEO_PAYLOAD is set (JSON).
 *
 * Usage:
 *   WORKFLOWS_URL=https://kolaria-dashboard-workflows-preview.<account>.workers.dev \
 *     bun ./scripts/cf-workflows-smoke.mjs
 */

const base = (process.env.WORKFLOWS_URL || "").replace(/\/$/, "");
if (!base) {
  console.error("Set WORKFLOWS_URL to the workflows Worker origin");
  process.exit(1);
}

const cases = [
  { queueName: "__wkf_workflow_smoke", expectKind: "flow" },
  { queueName: "__wkf_step_smoke", expectKind: "step" },
  { queueName: "__custom_wkf_workflow_smoke", expectKind: "flow" },
  { queueName: "not-a-queue", expectStatus: 400 },
];

async function smokeDemux() {
  console.log("demux against", `${base}/api/workflows/world-qstash`);
  for (const c of cases) {
    const res = await fetch(`${base}/api/workflows/world-qstash`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        queueName: c.queueName,
        message: { runId: "smoke" },
        messageId: "wmsg_smoke",
      }),
    });
    const text = await res.text();
    if (c.expectStatus) {
      if (res.status !== c.expectStatus) {
        throw new Error(
          `queueName=${c.queueName}: expected ${c.expectStatus}, got ${res.status} body=${text.slice(0, 200)}`
        );
      }
      console.log(`ok invalid ${c.queueName} -> ${res.status}`);
      continue;
    }
    // Demux itself should not 400. Upstream may 401 (QStash sig) or 500
    // without a real world; both prove routing past demux.
    if (res.status === 400 && /queueName/i.test(text)) {
      throw new Error(`demux rejected valid queueName=${c.queueName}: ${text}`);
    }
    console.log(
      `ok ${c.expectKind} ${c.queueName} -> ${res.status} (${text.slice(0, 80)})`
    );
  }
}

async function smokeGeoScan() {
  const raw = process.env.SMOKE_GEO_PAYLOAD;
  const secret = process.env.INTERNAL_WORKFLOW_SECRET;
  if (!(raw && secret)) {
    console.log(
      "skip geo-scan (set SMOKE_GEO_PAYLOAD + INTERNAL_WORKFLOW_SECRET)"
    );
    return;
  }
  const res = await fetch(`${base}/api/internal/workflows/geo-scan`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${secret}`,
    },
    body: raw,
  });
  const text = await res.text();
  console.log(`geo-scan -> ${res.status} ${text.slice(0, 200)}`);
  if (res.status !== 202) {
    throw new Error(`geo-scan expected 202, got ${res.status}`);
  }
}

await smokeDemux();
await smokeGeoScan();
console.log("smoke ok");
