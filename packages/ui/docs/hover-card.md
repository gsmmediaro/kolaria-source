# Hover Card

Use HoverCard when rich content on hover (profile previews, link previews).

Import from `@notra/ui/components/ui/hover-card`. Compose the pieces: `HoverCard`, `HoverCardTrigger`, `HoverCardContent`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { HoverCard } from "@notra/ui/components/ui/hover-card";

<HoverCard />
```
