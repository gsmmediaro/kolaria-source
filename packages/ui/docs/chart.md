# Chart

Use Bar when rendering a recharts chart with theme-aware tokens.

Import from `@notra/ui/components/ui/chart`. Compose the pieces: `Bar`, `BarChart`, `CartesianGrid`, `ChartContainer`, `ChartLegend`, `ChartLegendContent`, `ChartStyle`, `ChartTooltip`, `ChartTooltipContent`, `Rectangle`, `XAxis`, `YAxis`. Pick behavior through props, not className. `className` is for layout only (margin, flex/grid placement, width); the lint rules flag anything else — see `docs/design-system.md` at the repo root.

## Example

```tsx
import { Bar } from "@notra/ui/components/ui/chart";

<Bar />
```
