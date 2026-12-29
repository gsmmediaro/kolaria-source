# Collapsible

Use Collapsible when content toggles open and closed in place.

Import from `@notra/ui/components/ui/collapsible`. Compose the pieces: `Collapsible`, `CollapsibleTrigger`, `CollapsibleContent`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Collapsible } from "@notra/ui/components/ui/collapsible";

<Collapsible />
```
