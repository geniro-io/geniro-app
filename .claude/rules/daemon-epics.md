---
description: Epics (initiatives) — one level, a plan only a person approves, the check of the whole
paths:
  - "apps/daemon/src/v1/tasks/**/*epic*"
  - "apps/daemon/src/v1/agents/**/*epic*"
  - "apps/daemon/src/v1/mcp/tools/*epic*/**"
  - "apps/ui/src/renderer/tasks/*epic*"
---
# Epics

An epic is a card of type `epic` that holds other cards (`Task.parentId`). `EpicsService` owns its plan and its check; `epicPhaseOf` is the one place its phase is told.

- **No agent works an epic as a task**: `TaskRunsService` refuses the start (`EPIC_NOT_RUNNABLE`), `TaskDao.listForProject`, which the queue reads, leaves epics out (`listBoard` is what a board draws), no thread is attached to one, and neither a settle nor a merge moves one. Its two runs, planning and checking, are the project's own (`startProjectRun`): `Task.runId` names the planner, and that run's `taskId` stays empty.
- **One level** (user decision): an epic has no parent (`EPIC_NO_PARENT`); a card's epic is an open one of the same project (`EPIC_INVALID`). An epic waits for nothing and nothing waits for one (`EPIC_CANNOT_WAIT`). A card an agent works does not become an epic (`EPIC_CONVERT_BUSY`), and an epic with tasks or an approved plan stays one (`EPIC_HOLDS_TASKS`). Deleting an epic releases its tasks and deletes none.
- **An agent proposes, only a person approves** (user decision), whatever the approval mode or a label's instructions say: `plan_epic` writes a proposal and never a card, and approval has a route and no tool. A person changes an epic's tasks without a plan.
- A proposal is the WHOLE composition: an open task it leaves out is canceled on approval, one already started cannot be left out. It names the approved revision it was made from and is refused `PLAN_CHANGED` once that moved; a newer one replaces an unanswered one.
- **Approval is one transaction**, taken in the project's own line (`TasksService.serialized`): the revision, the cards, what they wait for and the cancels land together, or the autopilot's next tick starts a card before its blocker is written. A second press answers the same epic and creates nothing. A task started since the proposal fails the whole approval.
- The plan belongs to the epic, not to the thread that made it: archiving or deleting that thread loses nothing, and the epic can still be answered. The thread's flag is raised and lowered by Geniro (`raiseByGeniro`, `flagSeq`), so the Inbox counts one ask once.
- **An agent finishes a task of an epic only with its note** (`Task.handoff`): `update_task` refuses a move to In review or Done without one (`HANDOFF_REQUIRED`), and writes the note in the move's own statement, never before it. An agent puts no card into an epic and closes none (`EPIC_NEEDS_PLAN`, `EPIC_USER_CLOSES`). The note reaches the later tasks through `epicTaskBrief`, those it waited for first, within `EPIC_NOTES_IN_BRIEF_MAX`; the rest are named, never cut in the middle.
- **The whole is checked by a fresh agent** (user decision) once the last task closes, however it closed, one check at a time, against the conditions as they stood then. A task reopened or added makes a finished check `superseded`. It works in a worktree main cuts for that check alone (`worktrees/check-<uuid>`), as a card's run does, so it never stands in the user's checkout; the launch reaper takes it once no thread uses it. Main names the folder it cut from (`folder`), and the start is refused `RUN_PROJECT_MOVED`, with the worktree given back, once the epic's own folder, or else its project's, is another. Only the run Geniro started for the check may report it (`CHECK_ONLY`), with an answer to every condition; one whose run ended without a report is `failed`, never read as met. The armed autopilot may start a due check, within its cap, its breaker and its limit hold; planning is only ever a person's press.
- Only a person closes an epic (user decision), whatever its check found.
- What events missed while the daemon was down is read again at boot (`catchUp`).
