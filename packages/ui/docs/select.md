# Select

Use Select when picking one option from a dropdown list.

Import from `@notra/ui/components/ui/select`. Compose the pieces: `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Select } from "@notra/ui/components/ui/select";

<Select />
```
