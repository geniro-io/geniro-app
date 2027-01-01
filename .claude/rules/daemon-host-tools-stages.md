---
description: Host tools — move_stage and the stage writer, the user's own stage moves, and the stalled-stage nudge
paths:
  - "apps/daemon/src/v1/teams/**/stage*"
  - "apps/daemon/src/v1/teams/services/run-team*"
  - "apps/daemon/src/v1/mcp/tools/move-stage/**"
---
# Host tools — stages

- `StageService` is the ONE writer of `stage_change` rows, all in one chain per run, so two agents finishing the same stage cannot both succeed. `teams/utils/stage-validate.ts` is a twin of the renderer's.
- Never `walkAgain` a run whose pass would start other agents for a stage wake; the restart continuation's pass is the one that may.
