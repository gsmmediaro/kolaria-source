# Tooltip

Use Tooltip when a short label on hover/focus.

Import from `@notra/ui/components/ui/tooltip`. Compose the pieces: `Tooltip`, `TooltipTrigger`, `TooltipContent`, `TooltipProvider`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Tooltip } from "@notra/ui/components/ui/tooltip";

<Tooltip />
```
