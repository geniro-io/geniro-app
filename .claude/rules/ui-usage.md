---
description: Usage figures in the renderer — chart colours, line counts, dates and money
paths:
  - "apps/ui/src/renderer/stats/**"
  - "apps/ui/src/main/line-measurement-flush*"
  - "apps/ui/src/shared/line-totals*"
---
# Usage

- Chart colours come from `stats/charts/chart-theme.tsx` only.
- Line counts are measured in the renderer against a daemon-held baseline (`use-line-snapshots.ts`), silent on a phone. A git check that merely failed answers `null`; never replace a baseline over a timeout. Every path that stops or restarts the daemon first has the windows flush in-flight measurements (`main/line-measurement-flush.ts`).
- `dayRangeTitle` reads local days, never `iso.slice(0, 10)`. `formatUsd` is pinned to `en-US`. `formatPercent` never rounds up to a whole the value did not reach.
