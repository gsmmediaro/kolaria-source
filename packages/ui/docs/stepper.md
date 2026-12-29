# Stepper

Use Stepper when a multi-step flow with position indication.

Import from `@notra/ui/components/ui/stepper`. Compose the pieces: `Stepper`, `StepperList`, `StepperItem`, `StepperTrigger`, `StepperIndicator`, `StepperSeparator`, `StepperTitle`, `StepperDescription`, `StepperContent`, `StepperPrev`, `StepperNext`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Stepper } from "@notra/ui/components/ui/stepper";

<Stepper />
```
