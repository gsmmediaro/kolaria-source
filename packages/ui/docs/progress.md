# Progress

Use Progress when determinate or indeterminate progress.

Import from `@notra/ui/components/ui/progress`. Compose the pieces: `Progress`, `ProgressTrack`, `ProgressIndicator`, `ProgressLabel`, `ProgressValue`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Progress } from "@notra/ui/components/ui/progress";

<Progress />
```
