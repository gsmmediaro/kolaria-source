# Kbd

Use Kbd when rendering keyboard shortcuts.

Import from `@notra/ui/components/ui/kbd`. Compose the pieces: `Kbd`, `KbdGroup`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Kbd } from "@notra/ui/components/ui/kbd";

<Kbd />
```
