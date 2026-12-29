# Dialog

Use Dialog when a modal that blocks the page for input or confirmation.

Import from `@notra/ui/components/ui/dialog`. Compose the pieces: `Dialog`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Dialog } from "@notra/ui/components/ui/dialog";

<Dialog />
```
