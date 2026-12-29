# Button

Use Button when any clickable action.

Import from `@notra/ui/components/ui/button`.  Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `variant`: `default` `outline` `secondary` `ghost` `destructive` `link`
- `size`: `default` `xs` `sm` `lg` `icon` `icon-xs` `icon-sm` `icon-lg`

## Example

```tsx
import { Button } from "@notra/ui/components/ui/button";

<Button />
```
