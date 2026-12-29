# Input Group

Use InputGroup when an input with addons, icons, or buttons attached.

Import from `@notra/ui/components/ui/input-group`. Compose the pieces: `InputGroup`, `InputGroupAddon`, `InputGroupButton`, `InputGroupText`, `InputGroupInput`, `InputGroupTextarea`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `align`: `inline-start` `inline-end` `block-start` `block-end`
- `size`: `xs` `sm` `icon-xs` `icon-sm`

## Example

```tsx
import { InputGroup } from "@notra/ui/components/ui/input-group";

<InputGroup />
```
