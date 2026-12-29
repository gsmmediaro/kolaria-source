# Alert Dialog

Use AlertDialog when a destructive or irreversible action needs an explicit confirm before it runs.

Import from `@notra/ui/components/ui/alert-dialog`. Compose the pieces: `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`, `AlertDialogHeader`, `AlertDialogMedia`, `AlertDialogOverlay`, `AlertDialogPortal`, `AlertDialogTitle`, `AlertDialogTrigger`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { AlertDialog } from "@notra/ui/components/ui/alert-dialog";

<AlertDialog />
```
