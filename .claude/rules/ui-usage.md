---
description: Usage figures in the renderer — chart colours, line counts, dates and money
paths:
  - "apps/ui/src/renderer/stats/**"
  - "apps/ui/src/main/line-measurement-flush*"
---
# Usage

- Chart colours come from `stats/charts/chart-theme.tsx` only.
- Line counts are measured by the machine that holds the folder. Never replace a line-count baseline over a timeout: a git check that merely failed answers `null`. Every path that stops or restarts the daemon first has the windows flush in-flight line measurements (`main/line-measurement-flush.ts`).
- `formatUsd` is pinned to `en-US`.
