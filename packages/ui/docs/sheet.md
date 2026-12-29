# Sheet

Use Sheet when a panel sliding in from an edge.

Import from `@notra/ui/components/ui/sheet`. Compose the pieces: `Sheet`, `SheetTrigger`, `SheetClose`, `SheetContent`, `SheetHeader`, `SheetScrollArea`, `SheetFooter`, `SheetTitle`, `SheetDescription`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Sheet } from "@notra/ui/components/ui/sheet";

<Sheet />
```
