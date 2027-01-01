---
description: Cards taken from Linear and Jira — who owns the text, taking, refreshing, foreign words
paths:
  - "apps/daemon/src/v1/task-trackers/**"
  - "apps/daemon/src/v1/tasks/**/*tracker*"
  - "apps/daemon/src/v1/mcp-registry/**/mcp-tracker-reads*"
  - "apps/ui/src/renderer/tasks/*tracker*"
  - "apps/ui/src/renderer/tasks/take-tasks-*"
  - "apps/ui/src/renderer/tasks/use-take-tasks*"
  - "apps/ui/src/renderer/tasks/linked-strip*"
  - "apps/ui/src/renderer/components/tracker-*"
  - "apps/ui/src/renderer/settings/issue-trackers*"
  - "apps/daemon/src/v1/tasks/services/tasks.service*"
  - "apps/daemon/src/v1/tasks/tasks.types.ts"
  - "apps/daemon/src/v1/tasks/utils/task-prompt*"
---
# Cards from Linear and Jira

A card taken from Linear or Jira (`v1/task-trackers`, user decision) is a card of the board, linked to one issue.

- **The tracker owns a linked card's title and description, Geniro everything else**: only `TasksService.applyTracker` writes the two. A start, a continuation and an attach write their instructions from the card as it then stands (`TasksService.withCurrentCard`), never from the copy they began with: an Unlink meanwhile takes the agent's leave to write in the tracker back.
- The daemon reads a tracker only in a route a press reached (`network-constraints.md`, item 10). No field is asked of Linear unless its server is known to take it: an unknown one fails the whole call.
- **A read refused for want of a sign-in marks the connection** (`signInRefused`, in memory only): only where the press shows those words, cleared by a read that works and by a new or removed sign-in. It changes no status and no access — agents keep the server — and only the Integrations row asks for a new sign-in because of it.
- `source` of a linked card stays `geniro` and `TASK_SOURCES` never grows for a tracker: an older build on the same database refuses a value it does not know and would open no board, while a column it does not know it leaves unread.
- **An issue's text is somebody else's words**: `trackerInstructions` tells the agent so in `Run.taskInstructions`. Geniro itself writes nothing in the tracker. The page of a linked card draws the issue's text `MarkdownContent foreign`.
