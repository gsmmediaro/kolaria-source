# Breadcrumb

Use Breadcrumb when showing where the current page sits in the hierarchy.

Import from `@notra/ui/components/ui/breadcrumb`. Compose the pieces: `Breadcrumb`, `BreadcrumbList`, `BreadcrumbItem`, `BreadcrumbLink`, `BreadcrumbPage`, `BreadcrumbSeparator`, `BreadcrumbEllipsis`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Breadcrumb } from "@notra/ui/components/ui/breadcrumb";

<Breadcrumb />
```
