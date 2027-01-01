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
  - "apps/ui/src/renderer/mcp/tracker-rows*"
---
# Cards from Linear and Jira

A card taken from Linear or Jira (`v1/task-trackers`, user decision) is a card of the board, linked to one issue (`Task.trackerKind`, `trackerIssueId`, `trackerUrl`, `trackerState`; `sourceRef` holds the key it shows).

- **The tracker owns the title and the description, Geniro everything else.** While a card is linked both are refused to a person and to an agent alike (`TASK_TEXT_FROM_TRACKER`); they change only by Refresh, through `TasksService.applyTracker`, their one writer. Type, priority and due date are read once, when the card is made. Unlink keeps the text, gives it back to the user and takes the agent's leave to write in the tracker back: `Run.taskInstructions` of every run of the card says so from its next turn on, written in one transaction with the card. A start, a continuation and an attach write their instructions from the card as it then stands, in the project's line (`TasksService.withCurrentCard`), never from the copy they began with. An initiative is never linked (`trackerOf`), whatever its columns still hold from an older build, and one that becomes a task lets go of them.
- The daemon reads a tracker only in a route a press reached (`network-constraints.md`, item 10). Opening a board, a card or a run says how old the text is and asks for nothing. A change of the project in the Take tasks window asks for nothing either: its list then waits for **Load tasks**. A press that lists reads the texts too (`IssueTracker.list`), so looking at an issue asks for nothing. A field the tracker did not send stays absent on the wire, never null or empty: the window then draws no column or pill for it and says of a missing text that it was not sent, never that there is none. No field is asked of Linear unless its server is known to take it: an unknown one fails the whole call, so its project and assignee are not asked for.
- **Take makes a card in the column nothing starts by itself** (`quietColumn`) and starts nothing. One issue has one card a project: a second take, from another device at the same moment too, answers the first card, since the check and the write share the project's line. An unlinked card whose `sourceRef` names the issue, by key or by link, counts as that issue's (a link names its own site or workspace, so the same key on another one is another issue; `namesSameIssue`, by which an agent's `create_task` is refused too: `TASK_SOURCE_REF_TAKEN`); it is never linked by itself, because its text is somebody's own.
- **Refresh moves nothing**: no column, place, type, priority or label, whatever the issue's status. A reading older than the stored `readAt` is not written. An issue is `missing` only when every connection that can be asked says so, the one it was last read through among them, and a missing one keeps its last text.
- `source` of a linked card stays `geniro` and `TASK_SOURCES` never grows for a tracker: an older build on the same database refuses a value it does not know and would open no board, while a column it does not know it leaves unread.
- **An issue's text is somebody else's words**: `trackerInstructions` tells the agent so in `Run.taskInstructions`, beside what it may write in the tracker (the issue's status and a pull request link, with the tracker's own tools and the chat's approvals). Geniro writes nothing there and checks nothing of it: an instruction, not a lock. The text is made passive as it is read (`issue-text.ts`): a picture of the web becomes a link to it, and what would load a picture or open a file of this Mac or a page of the app stands as plain words. So it stays harmless where it is drawn like the user's own, in a chat's first message and on the card after Unlink. While the card is linked its page also draws it `MarkdownContent foreign`.
