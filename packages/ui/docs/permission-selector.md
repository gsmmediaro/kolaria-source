# Permission Selector

Use PermissionSelector when choosing capabilities/scopes for a member or key.

Import from `@notra/ui/components/ui/permission-selector`. Compose the pieces: `PermissionSelector`, `PermissionRow`, `PermissionOption`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { PermissionSelector } from "@notra/ui/components/ui/permission-selector";

<PermissionSelector />
```
