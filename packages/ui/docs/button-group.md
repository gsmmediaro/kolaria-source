# Button Group

Use ButtonGroup when a row of related actions should read as one control.

Import from `@notra/ui/components/ui/button-group`. Compose the pieces: `ButtonGroup`, `ButtonGroupSeparator`, `ButtonGroupText`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Variants

- `orientation`: `horizontal` `vertical`

## Example

```tsx
import { ButtonGroup } from "@notra/ui/components/ui/button-group";

<ButtonGroup />
```
