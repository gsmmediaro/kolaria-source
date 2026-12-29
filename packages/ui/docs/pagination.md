# Pagination

Use Pagination when paging controls for lists and tables.

Import from `@notra/ui/components/ui/pagination`. Compose the pieces: `Pagination`, `PaginationContent`, `PaginationEllipsis`, `PaginationItem`, `PaginationLink`, `PaginationNext`, `PaginationPrevious`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Pagination } from "@notra/ui/components/ui/pagination";

<Pagination />
```
