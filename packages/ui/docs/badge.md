# Badge

Use Badge when short status labels and counts on items.

Import from `@notra/ui/components/ui/badge`.  Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `variant`: `default` `secondary` `destructive` `success` `warning` `info` `outline` `ghost` `link`
- `size`: `default` `sm`

## Example

```tsx
import { Badge } from "@notra/ui/components/ui/badge";

<Badge />
```
