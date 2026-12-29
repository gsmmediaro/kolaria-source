# Table

Use Table when tabular data.

Import from `@notra/ui/components/ui/table`. Compose the pieces: `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableRow`, `TableCell`, `TableCaption`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Table } from "@notra/ui/components/ui/table";

<Table />
```
