---
description: Projects and tasks — a run's project, project chats, the task board and its types, a card's run, the autopilot, settling
paths:
  - "apps/daemon/src/v1/projects/**"
  - "apps/daemon/src/v1/tasks/**"
  - "apps/daemon/src/v1/teams/**/project-chat*"
  - "apps/daemon/src/v1/teams/**/task-board*"
  - "apps/daemon/src/v1/agents/**/host-board*"
  - "apps/daemon/src/v1/agents/**/project-*"
  - "apps/daemon/src/v1/mcp/tools/board/**"
  - "apps/daemon/src/utils/stop-cause*"
  - "apps/daemon/src/utils/repeated-create*"
  - "apps/daemon/src/v1/agents/utils/run-workplace*"
  - "apps/daemon/src/v1/command-center/utils/decision-stands*"
  - "apps/ui/src/renderer/command-center/board-attention*"
  - "apps/ui/src/main/daemon-pidfile*"
---
# Projects and tasks

## Which project a run belongs to

- A run's instructions, memory index and memory scope all follow the one project settled at its creation (`Run.projectId`).
- One live project per folder is enforced in the service, not by a unique index, since a project is soft-deleted.

## A project's texts

- `ProjectsService.update` is the one writer of a project's instructions.
- A project's own chat holds the same team and project tools as any chat (user decision).

## Who works

- The first level that names a worker decides who works a card (`resolveRunTarget`): the press, the card, its epic, the project. The queue, the start and the screens ask the same levels.
- A project holds no model, approval mode or account: its old columns are read by migration 0009 alone.

## Cards

- Never default a new card into an intake column: an armed project starts an agent on it at once. A column nobody named is `quietColumn`.
- **A create a client may press again** names the record it makes (`id`; `utils/repeated-create.ts` in the daemon, `repeated-create.ts` in the renderer), so a press repeated after a lost answer is answered with the first record, never a second one. **A create never writes to an existing record**: what becomes of a draft changed since is the user's choice.
- Module direction: `TasksModule` imports `ProjectsModule`, never the reverse.
- A Run press or a command-center start is never refused for a card that still waits on another one (user decision).
- **Closed is `done` or `canceled`** (`isClosedStatus`; user decision). Ask that one function, never `status === 'done'`, except where the work itself must have been delivered (an epic's progress, `lastDoneAt`).
- **Every card has one type** out of a fixed set (`TASK_TYPES`; user decision). A label a person writes is never changed.
- Keep the table `task_labels_before`, though only the `down` of migration `0010-task-types` reads it.
- Delete a card only through `TaskRunsService.removeCard`, which refuses one an agent works unless the caller asks for the agent to be stopped.
- Instructions of a type and of a label go into `Run.taskInstructions`, separate from `customInstructions`: forget must not purge them.

## A card's run

- **The daemon runs no git.**
- **A card begun in its own worktree stays in it** (user decision) after its project moves to another repository; `TaskWorkplaceService.folderOf` is the one place that answers which folder a card's run is made from, for a Run press, the queue and the manager's starts.
- **A card may work in its folder's checkout** (user decision). `TaskWorkplaceService.usesCheckout` is the one place that resolves it, never main or the renderer. The guard against a busy or unclean checkout covers starting a card only (user decision): schedules, a cardless start, a team run by hand, an attached thread and nested folders do not wait. Where a run was put is read from `Run.workplace` (`workplaceOf`), never from the folder's name or the option.
- `Task.runId` and `Run.taskId` are written together or not at all.
- **A card's team runs in `auto`** (user decision): every start of a card on a team, and whatever continues that run, puts every member in `auto`.
- **Attached cards** (`TaskLinkService`) are linked to a run already working: nothing is written to `worktrees.json` and the folder is never moved, committed or removed.
  - `attach_task` and `detach_task` are auto-approved, so the refusals in `TaskLinkService` are their only gate; they are called only on the user's own words.
  - Attaching never moves a card into an armed intake and never wakes an idle thread (user decision).

## The autopilot

- `decisionStands` is the twin of the renderer's `boardAttentionOf`: change them together.
- The queue is read on every tick, so read each run through `RunDao.queueFactsOf`, never a whole run row: a board card per finished thread made a start take seconds on a long history.
- A start refused for good (a 4xx other than 409) is held with no retry until the card or its run settings change (user decision).
- The autopilot takes no card from `done` or `canceled` (user decision).

## Settling

- `TaskSettleService` observes only: a run completing moves no card and writes no report. Never automate that.
- `utils/stop-cause.ts` is the twin of the UI's `writeStopCause`: change them together.

## Board tools and files

- Every write of a board tool goes through `TasksService`.
- Files an agent names are copied onto a card only through `TaskFilesService.copyOnto`, opened by `openArtifactFile` over `cardFileRoots`.
- `GET /v1/tasks/:taskId/image` reads only the card's own folder and `cardFileRoots` of its run. Never widen it to the card's picked files: the route that picks them is open to a paired device, so a picked path would read anything.
