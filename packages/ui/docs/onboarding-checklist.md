# Onboarding Checklist

Use OnboardingChecklist when a progress-tracked list of setup tasks.

Import from `@notra/ui/components/ui/onboarding-checklist`. Compose the pieces: `OnboardingChecklist`, `OnboardingChecklistContent`, `OnboardingChecklistHeader`, `OnboardingChecklistItem`, `OnboardingChecklistItems`, `OnboardingChecklistProgress`, `OnboardingChecklistTitle`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { OnboardingChecklist } from "@notra/ui/components/ui/onboarding-checklist";

<OnboardingChecklist />
```
