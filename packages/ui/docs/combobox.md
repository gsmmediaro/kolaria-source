# Combobox

Use Combobox when the user picks one value from a filterable list.

Import from `@notra/ui/components/ui/combobox`. Compose the pieces: `Combobox`, `ComboboxInput`, `ComboboxContent`, `ComboboxList`, `ComboboxItem`, `ComboboxGroup`, `ComboboxLabel`, `ComboboxCollection`, `ComboboxEmpty`, `ComboboxSeparator`, `ComboboxChips`, `ComboboxChip`, `ComboboxChipsInput`, `ComboboxTrigger`, `ComboboxValue`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Combobox } from "@notra/ui/components/ui/combobox";

<Combobox />
```
