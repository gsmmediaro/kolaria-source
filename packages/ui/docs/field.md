# Field

Use Field when a labeled form control with description and error slot.

Import from `@notra/ui/components/ui/field`. Compose the pieces: `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldGroup`, `FieldLegend`, `FieldSeparator`, `FieldSet`, `FieldContent`, `FieldTitle`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `orientation`: `vertical` `horizontal` `responsive`

## Example

```tsx
import { Field } from "@notra/ui/components/ui/field";

<Field />
```
