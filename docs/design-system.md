# Design system

`packages/ui` is the design-system reference. Every app consumes it; other repos copy this setup. The contract:

- **Semantic tokens only.** No raw colors (hex, `rgb()`, `hsl()`, `oklch()`) and no arbitrary Tailwind values in app code. Colors come from the tokens in `packages/ui/src/styles/globals.css` (`bg-primary`, `text-muted-foreground`, `border-border`, …).
- **Props, not restyle.** Pick component behavior through variant props. `className` on a `@notra/ui` component is for layout only — margin, flex/grid placement, width. Anything that changes how the component looks belongs in a new variant in `packages/ui`, not in a `className` override.
- **Typed props.** Variants are typed unions from `class-variance-authority`. No `any`; `bun run check-types` is part of CI.
- **Docs.** One short doc per primitive lives in `packages/ui/docs/<component>.md`. Regenerate after adding a component with `bun scripts/generate-component-docs.ts`.

## Enforcement

Two layers:

1. **Lint signals.** `oxlint.config.ts` runs the `@shadcn/lint` rules:
   - `shadcn/no-restyle` — className that changes a component's appearance. Per-component exceptions live in `contracts` (layout classes are always allowed).
   - `shadcn/no-raw-colors` — raw color literals in class names and styles.
   - `shadcn/no-arbitrary-values` — `[]` Tailwind values, except the `layout` category.
   - `shadcn/no-inline-styles` — `style={{ ... }}` props.
   - `shadcn/no-unknown-classes`, `shadcn/require-static-classes` — keep classes known and statically analyzable.
   `packages/ui/src/**` is lint-exempt: raw values inside components *are* the token implementation. Note `bun run check` treats warnings as failures and is red on existing violations — use the baseline gate below for pass/fail, lint output for finding what to fix.
2. **Shrink-only baseline (the gate).** `design-system-baseline.json` pins today's violations per file per rule. `bun scripts/check-design-system-baseline.ts` fails when a file gains violations or a new file/rule appears. After fixing violations, run `bun scripts/check-design-system-baseline.ts --write` and commit the smaller baseline — it may only shrink. `.github/workflows/ci.yml` runs this gate plus `check-types` on `instabox-medium`.

## Copying this setup to another repo

1. `bun add -d @shadcn/lint` (and oxlint/ultracite as in this repo's `package.json`).
2. Copy the `jsPlugins`, `settings.shadcn`, and `rules` `shadcn/*` entries from `oxlint.config.ts`. Adjust `settings.shadcn.ui` to the repo's component import path.
3. Copy `scripts/check-design-system-baseline.ts` and generate the baseline: `bun scripts/check-design-system-baseline.ts --write`, then commit `design-system-baseline.json`.
4. Copy the baseline step from `.github/workflows/ci.yml` (and keep `runs-on: instabox-medium`).
5. Copy `docs/design-system.md` and adjust paths. Generate per-component docs with `scripts/generate-component-docs.ts` pointed at the repo's components directory.
