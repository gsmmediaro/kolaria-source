# Avatar

Use Avatar when showing a user or org image with a fallback.

Import from `@notra/ui/components/ui/avatar`. Compose the pieces: `Avatar`, `AvatarImage`, `AvatarFallback`, `AvatarGroup`, `AvatarGroupCount`, `AvatarBadge`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Avatar } from "@notra/ui/components/ui/avatar";

<Avatar />
```
