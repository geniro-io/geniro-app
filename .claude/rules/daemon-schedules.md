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
- Times are the Mac's local wall time (`utils/next-fire.ts`), with no cron or date library; `nextFireAt` is recomputed when the time zone changes, after the fire it held is settled: one that came due, or whose wall time the new zone has already passed, is fired or missed like any other (`dueAfterZoneChange`), never dropped. Every N hours is one series from its start, straight through midnight, never restarting each day.
- **Grace**: a fire due more than 10 minutes before the daemon first saw it is missed, never started. A streak of missed fires is one marker, one row and one notification.
- **Busy** means the previous run is not terminal, holds live work, or waits on a question or approval. A busy fire is `skipped` and notifies nothing; Run now answers `409 SCHEDULE_RUN_ACTIVE`. Every Run now button reads `Schedule.busy`, never `lastRun.state`.
- **Pause**: 3 failures in a row disable the schedule. A start that failed counts as one, a worktree that could not be cut included. A run ended by a usage limit or an interruption neither counts nor resets the streak; a cancel moves nothing.
- **Cut off by a stop**: the boot closes interrupted runs before `ScheduleSettleService` listens, so `settleEndedFires` settles their fires (`utils/interrupted-runs.ts`); a run the daemon continues is still `running` and settles on its own ending.
- **A finished one-off** given a new time still ahead is switched on again; one paused before it ever ran stays paused.
- **Keep 5**: older chats of the schedule are archived only when settled, idle, seen and not pinned. Never archive a running chat.
- **On a stand** no schedule comes due, and `claimDue` hands out only fires claimed in this launch, never one a copied database holds.
- The starter `schedule` takes none of the autopilot's gates: the run's approval is the schedule's own. A saved agent that asks is refused at the start (`NEEDS_PERSON`), Run now included.
- **An agent's proposal** (`propose_schedule`, `ScheduleProposalsService`) writes nothing before the press: its card is raised and answered through `TeamCardsService` for a team run, whose lead alone is offered the tools, and through `ChatService` for a chat. The card lives in memory and is closed when its thread is archived. A `run_now` is refused before any card while `Schedule.busy` is set.
- **The fire worktree** is `<userData>/worktrees/sched-<fireId>`; the daemon derives the path (`scheduleFireFolder`, twin of main's `fireWorktreePath`) and never takes one from the caller. Its branch `geniro/sched-<name>-<date>` is never deleted with it: it holds the run's commits.
- **The oracle** (`POST /v1/schedules/worktrees/finished`) alone says a fire worktree may go; never ask `/v1/tasks/finished`, which counts an id with no card as finished. It answers finished only for a fire whose run is archived or gone, or that ended without one. A claimed fire, a started one whose run is not linked yet and a fire it does not know are not finished: their worktree may be about to be worked in. How the registry keeps fire rows apart from card rows: `apps/ui/src/main/AGENTS.md` → _Task worktrees_.
- **A start main cannot make**: it reports the fire failed when the worktree cannot be made or the start is refused with a 4xx other than 409, and only then gives the worktree back. A 409, a 5xx or a dropped connection is left for the next tick, which reuses that worktree. A finished fire's worktree goes the way a card's does: leftovers are committed to its branch first, a failed commit keeps the folder, the branch stays.
- The conductor and the claim, start, failed and finished routes are desktop only (`DesktopOnlyGuard`); a paired phone reads, edits, pauses and presses Run now.
- The parser of `schedules_changed` in `daemon-client.ts` is a twin of the daemon's schema.