# Message Scroller

Use MessageScroller when a chat-style list that pins to the latest message.

Import from `@notra/ui/components/ui/message-scroller`. Compose the pieces: `MessageScroller`, `MessageScrollerButton`, `MessageScrollerContent`, `MessageScrollerItem`, `MessageScrollerProvider`, `MessageScrollerViewport`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { MessageScroller } from "@notra/ui/components/ui/message-scroller";

<MessageScroller />
```
