# Scroll Area

Use ScrollArea when a scrollable region with styled scrollbars.

Import from `@notra/ui/components/ui/scroll-area`. Compose the pieces: `ScrollArea`, `ScrollBar`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { ScrollArea } from "@notra/ui/components/ui/scroll-area";

<ScrollArea />
```
