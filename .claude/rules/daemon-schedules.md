---
description: Scheduled tasks — fires and their states, claiming, missed and busy rules, the pause, fire worktrees and their oracle
paths:
  - "apps/daemon/src/v1/schedules/**"
  - "apps/ui/src/main/schedule-conductor*"
  - "apps/ui/src/renderer/scheduled/**"
  - "apps/daemon/src/v1/tasks/utils/task-worktree*"
  - "apps/ui/src/main/worktree-service*"
---
# Scheduled tasks

- Times are the Mac's local wall time (`utils/next-fire.ts`), with no cron or date library.
- Every Run now button reads `Schedule.busy`, never `lastRun.state`.
- An approved `run_now` or `delete` of an agent's proposal covers only the project, prompt and target its card showed (user decision).
- **On a server** a `started` fire without a run is one whose server did not say whether it began (`askedRunId`): it is busy, holds its worktree, and is linked, or let go, by what the server says of that id. It is let go in one statement that finds neither the chat nor the unanswered start (`endUnmade`), never on reads made before, and its chat is opened with the words kept in `askedPrompt`: the schedule may have been edited since.
- **The fire worktree**: the daemon derives its path (`scheduleFireFolder`, twin of main's `fireWorktreePath`) and never takes one from the caller. Its branch is never deleted with it: the branch holds the run's commits.
- **The oracle** (`POST /v1/schedules/worktrees/finished`) alone says a fire worktree may go; never ask `/v1/tasks/finished`, which counts an id with no card as finished.
- The parser of `schedules_changed` in `daemon-client.ts` is a twin of the daemon's schema.
