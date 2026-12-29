# Command

Use Command when a command palette or searchable action list.

Import from `@notra/ui/components/ui/command`. Compose the pieces: `Command`, `CommandDialog`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandShortcut`, `CommandSeparator`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Command } from "@notra/ui/components/ui/command";

<Command />
```
