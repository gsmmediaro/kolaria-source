# Carousel

Use CarouselApi when content needs horizontal paging.

Import from `@notra/ui/components/ui/carousel`. Compose the pieces: `CarouselApi`, `Carousel`, `CarouselContent`, `CarouselItem`, `CarouselPrevious`, `CarouselNext`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { CarouselApi } from "@notra/ui/components/ui/carousel";

<CarouselApi />
```
