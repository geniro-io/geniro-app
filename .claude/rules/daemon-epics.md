---
description: Epics (initiatives) — one level, a plan only a person approves, the check of the whole
paths:
  - "apps/daemon/src/v1/tasks/**/*epic*"
  - "apps/daemon/src/v1/agents/**/*epic*"
  - "apps/daemon/src/v1/mcp/tools/*epic*/**"
  - "apps/ui/src/renderer/tasks/*epic*"
  - "apps/daemon/src/v1/tasks/services/tasks.service*"
---
# Epics

- **No agent works an epic as a task**: its two runs, planning and checking, are the project's own.
- **One level** (user decision): an epic is never inside an epic. A card's epic is an open one of the same project (`EPIC_INVALID`). A card an agent works does not become an epic (`EPIC_CONVERT_BUSY`), and an epic with tasks or an approved plan stays one (`EPIC_HOLDS_TASKS`).
- **An agent proposes, only a person approves** (user decision), whatever the approval mode or a label's instructions say: `plan_epic` writes a proposal and never a card, and approval has a route and no tool.
- **An agent puts a card into an epic, or takes it out, on the user's own words** (user decision): the `epic` of `create_task` and `update_task`. It moves no card to another column. A chat not in `auto` is refused when the move changes who works the card, since a card that names nobody takes its epic's worker.
- **Approval starts nothing unless asked to** (user decision): the new cards land in `quietColumn`, and only `start` puts them where the autopilot takes work, with the plan's existing cards that stand in `quietColumn` (user decision), in the plan's order.
- **A thread has one flag**, so a later plan takes it from an earlier one: what stands under it is the plan or check whose `flagSeq` it is, never any plan of the run, and once that plan is answered the thread is flagged for its next one. It comes under the same buttons, so it takes no press and no key for its first half second (`usePressGuard`), in the thread and in the Inbox.
- **Approval is one transaction** in the project's own line (`TasksService.serialized`): cards, what they wait for and cancels land together, or the autopilot's next tick starts a card before its blocker is written. A card the plan would change or cancel that left the epic since is refused `PLAN_CHANGED`.
- **The whole is checked by a fresh agent** (user decision) once the last task closes, however it closed. The check works in a worktree main cuts for it alone, never in the user's checkout. The autopilot may start a due check; planning is only ever a person's press.
- Only a person closes an epic (user decision), whatever its check found.
