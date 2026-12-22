---
description: Scheduled tasks — fires and their states, claiming, missed and busy rules, the pause, keep-5, fire worktrees and their oracle
paths:
  - "apps/daemon/src/v1/schedules/**"
  - "apps/ui/src/main/schedule-conductor.ts"
  - "apps/ui/src/renderer/scheduled/**"
---
# Scheduled tasks

- A schedule belongs to a project and goes with it. Each due time gets one fire row, kept as history: `claimed` → `started` | `failed` | `missed`; `started` → `done` | `failed`; `skipped` and `missed` are written final.
- Claims are serialized and every state change is a compare-and-set on the state the caller read. Never start a run for a fire without winning that write (`409 SCHEDULE_FIRE_TAKEN`).
- Times are the Mac's local wall time (`utils/next-fire.ts`), with no cron or date library; `nextFireAt` is recomputed when the zone offset changes. Every N hours is one series from its start, straight through midnight, never restarting each day.
- **Grace**: a fire due more than 10 minutes before the daemon first saw it is missed, never started. A streak of missed fires is one marker, one row and one notification.
- **Busy** means the previous run is not terminal, holds live work, or waits on a question or approval. A busy fire is `skipped` and notifies nothing; Run now answers `409 SCHEDULE_RUN_ACTIVE`. Every Run now button reads `Schedule.busy`, never `lastRun.state`.
- **Pause**: 3 failures in a row disable the schedule. A run ended by a usage limit or an interruption neither counts nor resets the streak; a cancel moves nothing.
- **Keep 5**: older chats of the schedule are archived only when settled, idle and seen. Never archive a running chat.
- **On a stand** no schedule comes due, and `claimDue` hands out only fires claimed in this launch, never one a copied database holds.
- The starter `schedule` takes none of the autopilot's gates: the run's approval is the schedule's own.
- **The fire worktree** is `<userData>/worktrees/sched-<fireId>`; the daemon derives the path (`scheduleFireFolder`, twin of main's `fireWorktreePath`) and never takes one from the caller.
- **The oracle** (`POST /v1/schedules/worktrees/finished`) alone says a fire worktree may go; never ask `/v1/tasks/finished`, which counts an id with no card as finished. In `worktrees.json` a task-keyed function never touches a fire row, nor the reverse; a reaper without a fire oracle keeps fire rows.
- The conductor and the claim, start, failed and finished routes are desktop only (`DesktopOnlyGuard`); a paired phone reads, edits, pauses and presses Run now.
- The parser of `schedules_changed` in `daemon-client.ts` is a twin of the daemon's schema.
