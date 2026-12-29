#!/usr/bin/env bun
/**
 * Design-system baseline gate.
 *
 * Runs `oxlint --format=json`, extracts diagnostics from the shadcn design-system
 * rules (raw colors, arbitrary values, restyle, inline styles, unknown classes,
 * non-static classes), and compares them against `design-system-baseline.json`.
 *
 * The baseline is shrink-only:
 *   - more violations than the baseline records  -> FAIL
 *   - a file or rule that is not in the baseline -> FAIL
 *   - fewer violations than the baseline         -> PASS (prints a nudge to
 *     regenerate the baseline so the file shrinks)
 *
 * Regenerate after cleaning up violations:
 *   bun scripts/check-design-system-baseline.ts --write
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const BASELINE_PATH = join(ROOT, "design-system-baseline.json");

const DESIGN_SYSTEM_RULES = [
  "shadcn(no-arbitrary-values)",
  "shadcn(no-inline-styles)",
  "shadcn(no-raw-colors)",
  "shadcn(no-restyle)",
  "shadcn(no-unknown-classes)",
  "shadcn(require-static-classes)",
] as const;

type Baseline = Record<string, Record<string, number>>;

interface OxlintDiagnostic {
  code: string;
  severity: string;
  filename?: string;
}

interface OxlintReport {
  diagnostics?: OxlintDiagnostic[];
}

const write = process.argv.includes("--write");

const run = spawnSync("bunx", ["oxlint", "--format=json"], {
  cwd: ROOT,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

if (run.error) {
  console.error(`Failed to run oxlint: ${run.error.message}`);
  process.exit(2);
}

let report: OxlintReport;
try {
  report = JSON.parse(run.stdout) as OxlintReport;
} catch {
  console.error(
    "Could not parse oxlint JSON output. First 500 chars of stdout:"
  );
  console.error(run.stdout.slice(0, 500));
  console.error("stderr:", run.stderr.slice(0, 500));
  process.exit(2);
}

const current: Baseline = {};
for (const diag of report.diagnostics ?? []) {
  if (!(DESIGN_SYSTEM_RULES as readonly string[]).includes(diag.code)) {
    continue;
  }
  if (!diag.filename) {
    continue;
  }
  const file = relative(ROOT, diag.filename);
  current[file] ??= {};
  current[file][diag.code] = (current[file][diag.code] ?? 0) + 1;
}

const totalOf = (b: Baseline): number =>
  Object.values(b).reduce(
    (sum, rules) => sum + Object.values(rules).reduce((s, n) => s + n, 0),
    0
  );

const currentTotal = totalOf(current);

if (write) {
  writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
  console.log(
    `Wrote ${relative(ROOT, BASELINE_PATH)} with ${currentTotal} violations across ${Object.keys(current).length} files.`
  );
  process.exit(0);
}

if (!existsSync(BASELINE_PATH)) {
  console.error(
    `${relative(ROOT, BASELINE_PATH)} is missing. Run \`bun scripts/check-design-system-baseline.ts --write\` to create it.`
  );
  process.exit(2);
}

const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline;
const baselineTotal = totalOf(baseline);

const failures: string[] = [];
for (const [file, rules] of Object.entries(current)) {
  for (const [rule, count] of Object.entries(rules)) {
    const allowed = baseline[file]?.[rule] ?? 0;
    if (count > allowed) {
      failures.push(
        `${file}: ${rule} has ${count} violation(s), baseline allows ${allowed}`
      );
    }
  }
}

if (failures.length > 0) {
  console.error(
    `Design-system baseline exceeded (${currentTotal} violation(s), baseline: ${baselineTotal}):`
  );
  for (const line of failures) {
    console.error(`  ${line}`);
  }
  console.error(
    "\nUse semantic tokens, design-system component props, and allowed layout classes instead. See docs/design-system.md."
  );
  process.exit(1);
}

console.log(
  `Design-system baseline OK: ${currentTotal} violation(s), baseline allows ${baselineTotal}.`
);
if (currentTotal < baselineTotal) {
  console.log(
    `Baseline shrank by ${baselineTotal - currentTotal}. Run \`bun scripts/check-design-system-baseline.ts --write\` and commit the smaller baseline.`
  );
}
