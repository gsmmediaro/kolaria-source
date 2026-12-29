# Tabs

Use Tabs when switching between views in place.

Import from `@notra/ui/components/ui/tabs`. Compose the pieces: `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `variant`: `default` `line`

## Example

```tsx
import { Tabs } from "@notra/ui/components/ui/tabs";

<Tabs />
```
