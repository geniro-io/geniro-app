---
description: Host tools — move_stage and the stage writer, the user's own stage moves, and the stalled-stage nudge
paths:
  - 'apps/daemon/src/v1/teams/**/stage*'
  - 'apps/daemon/src/v1/teams/services/run-team*'
  - 'apps/daemon/src/v1/mcp/tools/move-stage/**'
---

# Host tools — stages

- `StageService` is the ONE writer of `stage_change` rows: a move is checked against the progress folded from every row (`teams/utils/stage-fold.ts`), written, folded into `Run.stageProgress` and announced, all in one chain per run (`RunWriteQueue`, which archiving shares; deleting does not, so a move and a nudge re-read that the run exists), so two agents finishing the same stage cannot both succeed (`STAGE_NOT_CURRENT`). Rules: `teams/utils/stage-validate.ts`, twin of the renderer's. A refusal names its fix.
- `move_stage` is offered to every member of a run whose snapshot has walkable stages. No auto-approval.
- The static stage map is an instruction part (`stageMapPrompt`): it joins `sessionKey` and never changes mid-run. The CURRENT stage rides each turn's prompt after the user's words, every call-tool reply, every wake and every `move_stage` reply — never the system prompt, a compaction or a slash command.
- A staged run's row is created with its starting progress (`initialStageProgress`, the one write outside `StageService`). A move whose column write fails still counts; the column is rewritten later.
- The user's own moves (`StageWakeService.userMove`) go through the same `move`, a stale `expectedRev` refused `409 STAGE_PROGRESS_CHANGED`. The run's LEAD is then woken through `HostWakeBus`; where no waker can take it, the run is continued when its pass would start the lead alone, else a note is owed (`woke: false`). Each move is its own wake key: a shared key replaces the earlier move's reason. Never `walkAgain` a run whose pass would start other agents for a stage wake; the restart continuation's pass is the one that may.
- The nudge: a completed run idle with a stage still current gets ONE `nudge` row and a lead wake per (stage, revision), never while archived or while it waits on something the status cannot show (a limit reset, a restart continuation, a monitor, a user-stopped monitor its agent has not heard of). A second settle at the same point writes `stalled` only when the lead said nothing since: a lead that answered is waiting on the user, which is no stall.
