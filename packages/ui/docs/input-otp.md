# Input Otp

Use InputOTP when one-time-code entry, one character per slot.

Import from `@notra/ui/components/ui/input-otp`. Compose the pieces: `InputOTP`, `InputOTPGroup`, `InputOTPSlot`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { InputOTP } from "@notra/ui/components/ui/input-otp";

<InputOTP />
```
