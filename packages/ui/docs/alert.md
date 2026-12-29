# Alert

Use Alert when a persistent inline message must sit in the layout (not a toast).

Import from `@notra/ui/components/ui/alert`. Compose the pieces: `Alert`, `AlertTitle`, `AlertDescription`, `AlertAction`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `variant`: `default` `destructive` `info` `success` `warning`

## Example

```tsx
import { Alert } from "@notra/ui/components/ui/alert";

<Alert />
```
