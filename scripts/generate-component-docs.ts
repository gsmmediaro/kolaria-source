#!/usr/bin/env bun
/**
 * Generates packages/ui/docs/<component>.md for every primitive in
 * src/components/ui/. Each doc has when-to-use, the exported pieces, variant
 * prop values pulled from the component's cva definitions, and one example.
 *
 * Re-run after adding a component: bun scripts/generate-component-docs.ts
 * A doc is regenerated only when it is missing or its generated body differs,
 * so the file stays a pure projection of the component source — do not edit
 * generated docs by hand.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UI_DIR = join(import.meta.dirname, "../packages/ui/src/components/ui");
const DOCS_DIR = join(import.meta.dirname, "../packages/ui/docs");

/** One-line purpose per component, keyed by file slug. */
const PURPOSE: Record<string, string> = {
  "alert-dialog":
    "a destructive or irreversible action needs an explicit confirm before it runs",
  alert: "a persistent inline message must sit in the layout (not a toast)",
  avatar: "showing a user or org image with a fallback",
  badge: "short status labels and counts on items",
  breadcrumb: "showing where the current page sits in the hierarchy",
  "button-group": "a row of related actions should read as one control",
  button: "any clickable action",
  card: "grouping related content in a bordered surface",
  "carousel-progress": "a progress indicator tied to carousel position",
  carousel: "content needs horizontal paging",
  chart: "rendering a recharts chart with theme-aware tokens",
  collapsible: "content toggles open and closed in place",
  combobox: "the user picks one value from a filterable list",
  "command-tabs": "command palette behavior inside tabbed views",
  command: "a command palette or searchable action list",
  "context-menu": "right-click actions on an element",
  dialog: "a modal that blocks the page for input or confirmation",
  "dropdown-menu": "a menu of actions behind a trigger",
  "expandable-tabs": "compact tab strip that expands on selection",
  field: "a labeled form control with description and error slot",
  "gradient-rounded-chart": "a decorative rounded gradient chart",
  "hover-card": "rich content on hover (profile previews, link previews)",
  "input-group": "an input with addons, icons, or buttons attached",
  "input-otp": "one-time-code entry, one character per slot",
  input: "single-line text entry",
  kbd: "rendering keyboard shortcuts",
  label: "text associated with a form control",
  "message-scroller": "a chat-style list that pins to the latest message",
  "onboarding-checklist": "a progress-tracked list of setup tasks",
  pagination: "paging controls for lists and tables",
  "partial-line": "a partial divider line (layout accent)",
  "permission-option": "one selectable option inside a permission row",
  "permission-row": "one row inside a permission selector",
  "permission-selector": "choosing capabilities/scopes for a member or key",
  popover: "anchored floating content that is not a menu",
  progress: "determinate or indeterminate progress",
  "radial-chart": "a single-value radial/donut metric",
  "radio-group": "one choice from a short visible set",
  "scroll-area": "a scrollable region with styled scrollbars",
  "section-ticks": "tick marks separating page sections",
  select: "picking one option from a dropdown list",
  separator: "visual divider between content",
  sheet: "a panel sliding in from an edge",
  sidebar: "the app shell navigation sidebar",
  skeleton: "loading placeholder shaped like the content",
  sonner: "app-wide toast notifications (the `Toaster`)",
  stepper: "a multi-step flow with position indication",
  switch: "a boolean toggle",
  table: "tabular data",
  tabs: "switching between views in place",
  textarea: "multi-line text entry",
  "title-card": "a card whose header carries the section title",
  tooltip: "a short label on hover/focus",
};

const EXPORT_RE = /export\s*\{([^}]*)\}/;
const VARIANT_KEY_RE = /^(\s{6})(\w+):\s*\{([\s\S]*?)\n\1\}/gm;
const VALUE_RE = /"([^"]+)"|(\w[\w-]*):\s*"/g;

const title = (slug: string): string =>
  slug
    .split("-")
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");

const check = process.argv.includes("--check");

let created = 0;
const drift: string[] = [];
for (const file of readdirSync(UI_DIR)) {
  if (!file.endsWith(".tsx")) {
    continue;
  }
  const slug = file.replace(/\.tsx$/, "");
  const source = readFileSync(join(UI_DIR, file), "utf8");
  const exports_ = (source.match(EXPORT_RE)?.[1] ?? "")
    .split(",")
    .map((e) => e.trim().replace(/^type\s+/, ""))
    .filter(Boolean);
  const components = exports_.filter((e) => /^[A-Z]/.test(e));
  const main = components[0] ?? title(slug);

  const variants: string[] = [];
  for (const m of source.matchAll(VARIANT_KEY_RE)) {
    const values = [
      ...new Set(
        [...m[3].matchAll(/^\s{8}"?(\w[\w-]*)"?:/gm)].map((v) => `\`${v[1]}\``)
      ),
    ].join(" ");
    if (values) {
      variants.push(`- \`${m[2]}\`: ${values}`);
    }
  }

  const purpose =
    PURPOSE[slug] ??
    `the ${title(slug)} primitive — see the source for its contract`;

  const body = `# ${title(slug)}

Use ${main} when ${purpose}.

Import from \`@notra/ui/components/ui/${slug}\`. ${
    components.length > 1
      ? `Compose the pieces: ${components.map((c) => `\`${c}\``).join(", ")}.`
      : ""
  } Pick behavior through props, not className. \`className\` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see \`docs/design-system.md\` at the repo root.
${variants.length > 0 ? `\n## Variants\n\n${variants.join("\n")}\n` : ""}
## Example

\`\`\`tsx
import { ${components[0] ?? main} } from "@notra/ui/components/ui/${slug}";

<${components[0] ?? main} />
\`\`\`
`;

  const docPath = join(DOCS_DIR, `${slug}.md`);
  if (check) {
    const existing = existsSync(docPath) ? readFileSync(docPath, "utf8") : null;
    if (existing !== body) {
      drift.push(`packages/ui/docs/${slug}.md`);
    }
  } else {
    writeFileSync(docPath, body);
  }
  created += 1;
}
if (check) {
  if (drift.length > 0) {
    console.error(
      `Component docs are out of date (${drift.length}):\n  ${drift.join("\n  ")}\nRun \`bun scripts/generate-component-docs.ts\` and commit.`
    );
    process.exit(1);
  }
  console.log(`Component docs up to date (${created}).`);
} else {
  console.log(`wrote ${created} docs to packages/ui/docs/`);
}
