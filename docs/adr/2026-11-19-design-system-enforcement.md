# Enforce the design system with lint, a baseline, and CI

- Date: 2026-11-19
- Related: `oxlint.config.ts`, `scripts/check-design-system-baseline.ts`, `.github/workflows/ci.yml`, `docs/design-system.md`, `packages/ui/docs/`

## Context

Kolaria (`packages/ui`) is the design-system reference other repos copy. Stefan's standing rule (2026-11-19, Emil Kowalski rule) requires semantic tokens only, strict typed props, and lint/CI checks that fail when a component or token is used incorrectly. Before this change the repo already had `@shadcn/lint` wired into `oxlint.config.ts`, but every shadcn rule was set to `warn`, `packages/ui/src/**` was excluded from linting, there was no CI workflow at all, and there were no per-component usage docs.

## Constraints and evidence

- The shadcn rules cover the mechanical checks we need (`no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`), so no custom plugin is required.
- `bun run check` (ultracite) **already exits 1 on clean `main`**: it counts warnings as failures and there are ~6,580 existing shadcn warnings plus ~259 other diagnostics. Verified by stashing this change and running it on `main`. So "the repo's lint command" cannot be the gate — it has been red since before this work.
- Turning the shadcn rules to `error` changes severities but not the pass/fail outcome: `check` is red either way on `main`. Severity is therefore not the lever; a dedicated gate is.
- `packages/ui/src/**` stays ignored: the components are the token implementation, and raw values inside them are intentional (the rule's `ui` setting already scopes checks to consumers).
- Strict prop typing is already enforced by TypeScript (`bun run check-types`) plus the `class-variance-authority` variant unions the components declare.
- GitHub-hosted CI is off by policy; workflows must use `runs-on: instabox-medium`.

## Decision

Enforce the design system in two working layers, both exercised in CI on Instabox:

1. **A shrink-only baseline gate.** `scripts/check-design-system-baseline.ts` runs `oxlint --format=json`, extracts violations of the six shadcn rules per file per rule, and compares them against the committed `design-system-baseline.json`. It fails — exit 1, red CI — when any file gains violations or a file/rule not in the baseline appears. It may only shrink (`--write` regenerates). Existing violations are grandfathered and pinned, never silently added to. Verified: a file with an arbitrary value, a restyle, a raw color, and an inline style failed the gate on all four rule classes; after deletion it passed.
2. **Docs.** `docs/design-system.md` states the token contract and how another repo copies the lint config, baseline script, and CI job. `packages/ui/docs/<component>.md` holds a generated when-to-use / variants / example doc per primitive, refreshed by `scripts/generate-component-docs.ts`.

The shadcn rules stay at `warn` in `oxlint.config.ts`: since `check` was already red on main, bumping severity would only add noise, while the baseline gate is what actually blocks regressions. `no-restyle` keeps its `contracts` and `allow: ["layout"]` as the sanctioned extension points. Type strictness runs as `check-types` in the same CI job.

## Alternatives considered

- **Fix all violations first, then enable errors.** Rejected: ~6,800 diagnostics across ~900 files, a large refactor mixed into a config PR touching runtime code, against the one-area-per-PR rule. The baseline reaches the same end state incrementally.
- **Turn the shadcn rules to `error` as the gate.** Rejected: `check` is already red on main at `warn` (ultracite fails on warnings), so severity changes nothing observable and the repo keeps a permanently-red lint command either way. The baseline gate is per-file precise instead of a global red.
- **Custom ESLint/oxlint plugin for token checks.** Rejected: `@shadcn/lint` already covers raw colors, arbitrary values, and restyle detection.
- **`stylelint`/Tailwind class regexes on raw colors.** Rejected: `shadcn/no-raw-colors` already catches hex/rgb/hsl/oklch in class names and inline style props; a second tool adds weight for marginal coverage.

## Consequences

- Any new raw color, arbitrary value, component restyle, or inline style in app code fails the baseline gate and CI immediately; the per-file comparison also catches new files.
- The grandfathered violations live in `design-system-baseline.json` (108K, ~3,000 lines). Cleanup PRs shrink it via `--write` until it can be deleted.
- Other repos can copy the lint config, baseline script, and CI job verbatim (see `docs/design-system.md`).
- The shadcn rules remain visible as warnings in local `check` output, so violations surface during development even though only the gate blocks merge.
- Editing a grandfathered file can surface its pre-existing violations on the next gate run — intended friction.

## Reconsider when

- The baseline file is empty, at which point the script reduces to "no design-system violations, period" and could be folded into the plain lint check.
- `@shadcn/lint` adds a native baseline mechanism, making `check-design-system-baseline.ts` redundant.
- `packages/ui` needs linting too (e.g. after splitting primitives from their raw-value implementations).
