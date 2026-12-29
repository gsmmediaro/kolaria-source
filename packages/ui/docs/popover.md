# Popover

Use Popover when anchored floating content that is not a menu.

Import from `@notra/ui/components/ui/popover`. Compose the pieces: `Popover`, `PopoverContent`, `PopoverDescription`, `PopoverHeader`, `PopoverTitle`, `PopoverTrigger`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Popover } from "@notra/ui/components/ui/popover";

<Popover />
```
