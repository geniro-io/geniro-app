---
description: Projects and tasks — a run's project, project chats, the task board, its types, epics and views, and its runs
paths:
  - "apps/daemon/src/v1/projects/**"
  - "apps/daemon/src/v1/tasks/**"
  - "apps/daemon/src/v1/task-trackers/**"
  - "apps/daemon/src/v1/teams/**/project-chat*"
  - "apps/daemon/src/v1/teams/**/task-board*"
  - "apps/daemon/src/v1/agents/**/host-board*"
  - "apps/daemon/src/v1/agents/**/project-*"
  - "apps/daemon/src/v1/agents/**/*epic*"
  - "apps/daemon/src/v1/mcp/tools/board/**"
  - "apps/daemon/src/v1/mcp/tools/*epic*/**"
  - "apps/daemon/src/utils/stop-cause*"
---
# Projects and tasks

## Which project a run belongs to

- Settled once, when the run is created (`ProjectScopeService.placeNewRun`), and stored as `Run.projectId` + `projectSource`: the project chosen at the start, explicitly none (`projectId: null`), its card's project, else the live project bound to its folder or the CLOSEST folder above it, after `ProjectRootsService.rootsOf` maps a worktree to its repository. The home folder and `/` count only as an exact match. An unknown or deleted id is passed over.
- Instructions, memory index and memory scope all follow that one answer. A run from before the columns is resolved where asked (`projectOfRun`).
- One live project per folder, enforced in the service, not a unique index (soft delete).

## A project's texts

- Instructions are blocks (`Project.instructionBlocks`); `Project.instructions` is derived on every write and is what a run's snapshot composes.
- `ProjectsService.update` is their one writer, serialized; a quoted `expectedInstructionsRevision` the project has moved past is refused `409 PROJECT_INSTRUCTIONS_DRIFT` with nothing written. Each change is logged in `project_instruction_changes` with who made it. Text an analysis writes is refused control and invisible format characters.
- Every create, update, delete and autopilot-breaker move publishes `projects_changed {projectId, textsOnly?}` to every client.
- **A project's own chats** (`ProjectChatService`) are system chats marked `Run.editsProjectId`, deleted with their project. They hold the same team and project tools as any chat (user decision), their own project being what a call naming none means. Each turn is re-briefed from `utils/project-chat-instructions.ts`, never with the team file's path. Never `save_team_change` or the analysis tools.

## Who works

- A project, a card and a schedule name one worker: `teamSlug`, `agentId` (a saved agent) or `agentKind` (a bare CLI), in that order where several are stored; writing one clears the others (`utils/worker.ts`). The first level that names any of them decides (`resolveRunTarget`): the press, the card, its epic (`epicLevel`), the project. The queue, the start and the screens ask the same levels.
- Model (with its window and parameters), approvals and account are fields of a bare CLI only; an agent and a team bring their own. A project holds none: its old columns are read by migration 0009 alone.
- A card or a schedule with nobody at any level waits with that reason, and no worktree is cut for it.

## Cards

- `Task.folder` null means INHERIT the project's folder, resolved at read sites. Never snapshot it at create.
- `create_task` defaults a new card to `backlog`; never default one into an intake column — an armed project starts an agent on it within seconds.
- `Task.position` is allocated past the column's live max, never from a count; only `reorder` renumbers. A card whose start failed goes back to its position, except the autopilot's, which goes to the end so the next card is handed out.
- Module direction: `TasksModule` imports `ProjectsModule`, never the reverse; the queue split lives in `v1/tasks` because of that. No cascades: `ProjectsService.remove` deletes tasks itself, and the board's views, plans and checks through `BoardProjectRemovalService`.
- **Blocked by**: cards of the SAME project; a loop, itself or an unknown card is refused `TASK_BLOCKED_BY_INVALID` with nothing saved. While armed, the queue holds a card with a live blocker that is not closed (a deleted one is ignored); a Run press or a command-center start is never refused for it (user decision).
- **Closed is `done` or `canceled`** (`isClosedStatus`; user decision): a canceled card holds nobody back, lets its worktree go as a done one does and is never a column the autopilot takes from. Ask that one function, never `status === 'done'`, except where the work itself must have been delivered (an epic's progress, `lastDoneAt`).
- **Every card has one type** (`TASK_TYPES`; a fixed set, user decision), `task` when none is named. What each is for and must end with is `TASK_TYPE_FACTS`, the one text the prompts read. A label is free text beside it; an agent's label that names a type is left out of a card and refused in a plan, unless a label's instructions for this project or every one stand under that name in any spelling (`labelKey`); then it is written as they spell it. A label a person writes is never changed, and its instructions reach the run whatever its case (`LabelInstructionsService.rowsFor`, as "Agent reads" says).
- Migration `0010-task-types` read the type off the labels and took off only the label that repeated it, never one with live instructions, whose text would stop arriving. What a card had is in `task_labels_before`, which only the step's `down` reads.
- **Saved views** (`TaskViewsService`) belong to the project, not to a device: every write announces `projects_changed`, and deleting one touches no card.
- A card is deleted only through `TaskRunsService.removeCard`: one an agent works, in any column, is refused `409 TASK_AGENT_WORKING` with nothing changed unless the caller asks for the agent to be stopped, judged by the queue's own `working` question at that moment and never by what the caller has read. `delete_task` never stops another card's agent.
- A delete is announced `task_changed` with `reason: 'deleted'`, and the board prunes the card's worktree off it, keeping a dirty tree and the branch. While a thread works in that worktree the announce carries no reason, and comes again with it once the work ends; `finishedAmong` answers for a deleted card by the same question.
- A reported merge moves only a card still `in_review`, only for a URL its run captured.
- Instructions of a type and of a label are rows of one table (`label_instructions.kind`), and nothing replaces anything: the type's result, then its instructions, then each label's in the card's own order, every project's before this one's. The narrower comes later and wins, and the card's own text wins over all, which the text itself tells the agent. They go into `Run.taskInstructions`, separate from `customInstructions` (forget must not purge them), re-resolved on resume.

## Linked cards

A card taken from Linear or Jira (`v1/task-trackers`, user decision 2026-12-30) is a card of the board, linked to one issue (`Task.trackerKind`, `trackerIssueId`, `trackerUrl`, `trackerState`; `sourceRef` holds the key it shows).

- **The tracker owns the title and the description, Geniro everything else.** While a card is linked both are refused to a person and to an agent alike (`TASK_TEXT_FROM_TRACKER`); they change only by Refresh, through `TasksService.applyTracker`, their one writer. Type, priority and due date are read once, when the card is made. Unlink keeps the text, gives it back to the user and takes the agent's leave to write in the tracker back: `Run.taskInstructions` of every run of the card says so from its next turn on, written in one transaction with the card. A start, a continuation and an attach write their instructions from the card as it then stands, in the project's line (`TasksService.withCurrentCard`), never from the copy they began with. An initiative is never linked (`trackerOf`), whatever its columns still hold from an older build, and one that becomes a task lets go of them.
- The daemon reads a tracker only in a route a press reached (`network-constraints.md`, item 10). Opening a board, a card or a run says how old the text is and asks for nothing. A change of the project in the Take tasks window asks for nothing either: its list then waits for **Load tasks**. A press that lists reads the texts too (`IssueTracker.list`), so looking at an issue asks for nothing. A field the tracker did not send stays absent on the wire, never null or empty: the window then draws no column or pill for it and says of a missing text that it was not sent, never that there is none. No field is asked of Linear unless its server is known to take it: an unknown one fails the whole call, so its project and assignee are not asked for.
- **Take makes a card in the column nothing starts by itself** (`quietColumn`) and starts nothing. One issue has one card a project: a second take, from another device at the same moment too, answers the first card, since the check and the write share the project's line. An unlinked card whose `sourceRef` names the issue, by key or by link, counts as that issue's (a link names its own site or workspace, so the same key on another one is another issue; `namesSameIssue`, by which an agent's `create_task` is refused too: `TASK_SOURCE_REF_TAKEN`); it is never linked by itself, because its text is somebody's own.
- **Refresh moves nothing**: no column, place, type, priority or label, whatever the issue's status. A reading older than the stored `readAt` is not written. An issue is `missing` only when every connection that can be asked says so, the one it was last read through among them, and a missing one keeps its last text.
- `source` of a linked card stays `geniro` and `TASK_SOURCES` never grows for a tracker: an older build on the same database refuses a value it does not know and would open no board, while a column it does not know it leaves unread.
- **An issue's text is somebody else's words**: `trackerInstructions` tells the agent so in `Run.taskInstructions`, beside what it may write in the tracker (the issue's status and a pull request link, with the tracker's own tools and the chat's approvals). Geniro writes nothing there and checks nothing of it: an instruction, not a lock. The text is made passive as it is read (`issue-text.ts`): a picture of the web becomes a link to it, and what would load a picture or open a file of this Mac or a page of the app stands as plain words. So it stays harmless where it is drawn like the user's own, in a chat's first message and on the card after Unlink. While the card is linked its page also draws it `MarkdownContent foreign`.

## Epics

An epic is a card of type `epic` that holds other cards (`Task.parentId`). `EpicsService` owns its plan and its check; `epicPhaseOf` is the one place its phase is told.

- **No agent works an epic as a task**: `TaskRunsService` refuses the start (`EPIC_NOT_RUNNABLE`), `TaskDao.listForProject`, which the queue reads, leaves epics out (`listBoard` is what a board draws), no thread is attached to one, and neither a settle nor a merge moves one. Its two runs, planning and checking, are the project's own (`startProjectRun`): `Task.runId` names the planner, and that run's `taskId` stays empty.
- **One level** (user decision): an epic has no parent (`EPIC_NO_PARENT`); a card's epic is an open one of the same project (`EPIC_INVALID`). An epic waits for nothing and nothing waits for one (`EPIC_CANNOT_WAIT`). A card an agent works does not become an epic (`EPIC_CONVERT_BUSY`), and an epic with tasks or an approved plan stays one (`EPIC_HOLDS_TASKS`). Deleting an epic releases its tasks and deletes none.
- **An agent proposes, only a person approves** (user decision), whatever the approval mode or a label's instructions say: `plan_epic` writes a proposal and never a card, and approval has a route and no tool. A person changes an epic's tasks without a plan.
- A proposal is the WHOLE composition: an open task it leaves out is canceled on approval, one already started cannot be left out. It names the approved revision it was made from and is refused `PLAN_CHANGED` once that moved; a newer one replaces an unanswered one.
- **Approval is one transaction**, taken in the project's own line (`TasksService.serialized`): the revision, the cards, what they wait for and the cancels land together, or the autopilot's next tick starts a card before its blocker is written. A second press answers the same epic and creates nothing. A task started since the proposal fails the whole approval.
- The plan belongs to the epic, not to the thread that made it: archiving or deleting that thread loses nothing, and the epic can still be answered. The thread's flag is raised and lowered by Geniro (`raiseByGeniro`, `flagSeq`), so the Inbox counts one ask once.
- **An agent finishes a task of an epic only with its note** (`Task.handoff`): `update_task` refuses a move to In review or Done without one (`HANDOFF_REQUIRED`), and writes the note in the move's own statement, never before it. An agent puts no card into an epic and closes none (`EPIC_NEEDS_PLAN`, `EPIC_USER_CLOSES`). The note reaches the later tasks through `epicTaskBrief`, those it waited for first, within `EPIC_NOTES_IN_BRIEF_MAX`; the rest are named, never cut in the middle.
- **The whole is checked by a fresh agent** (user decision) once the last task closes, however it closed, one check at a time, against the conditions as they stood then. A task reopened or added makes a finished check `superseded`. It works in a worktree main cuts for that check alone (`worktrees/check-<uuid>`), as a card's run does, so it never stands in the user's checkout; the launch reaper takes it once no thread uses it. Only the run Geniro started for the check may report it (`CHECK_ONLY`), with an answer to every condition; one whose run ended without a report is `failed`, never read as met. The armed autopilot may start a due check, within its cap, its breaker and its limit hold; planning is only ever a person's press.
- Only a person closes an epic (user decision), whatever its check found.
- What events missed while the daemon was down is read again at boot (`catchUp`).

## A card's run

- **The daemon runs no git.** The run works where the daemon reads it, never where a caller says: the worktree main cut for the card (`taskRunFolder`, twin of main's `WORKTREES_DIR_NAME`) unless it gets none, else the card's folder, else its project's. The start route is desktop only; a paired device presses Run through Electron main.
- **A card may work in its folder's checkout** (user decision): `Task.createWorktree` (null inherits) over `Project.createWorktree` (true). `TaskWorkplaceService.usesCheckout` is the one place that resolves it, never main or the renderer; a card whose worktree still stands keeps it whatever the option says. A folder in no git repository is such a checkout with the option on too (`CheckoutState.cutsWorktrees`, twin of main's `isInRepository`): cards there take turns, and `Run.workplace` records `folder`. The guard covers starting a card only (user decision): schedules, a cardless start, a team run by hand, an attached thread and nested folders do not wait. Where a run was put is recorded on it (`Run.workplace`, written at its start and at every move), and its card and every head of its thread read that record (`workplaceOf`), never the folder's name or the option. A start whose caller read the other answer is refused `TASK_WORKPLACE_CHANGED`.
  - The checkout is the git root of the folder (`checkoutStateOf`), so a subfolder shares it and a linked worktree does not. It is busy while any run but the card's own, an ordinary chat included, is `running` or held by `RunLiveWork` there. Starts in one checkout are serialized across projects.
  - Busy, or not measured clean by main, is refused (`TASK_CHECKOUT_BUSY`, `TASK_CHECKOUT_NOT_CLEAN`) to everyone but a person's press that says `checkoutConfirmed`. The queue holds such a card BEFORE the cap (`kind: 'checkout'`) and hands out at most one card per checkout.
  - What the agent may do there (no worktree or branch, the user's changes left alone, nothing committed on a main branch) is `checkoutInstructions` in `Run.taskInstructions`: an instruction, not a lock. Every start rewrites it, a continued team's too.
- `Task.runId` and `Run.taskId` are written together or not at all; `abandon` deletes the run it created. Two start guards: `TasksService.claimStart` and `assertNotAlreadyRunning`.
- **A card's team runs in `auto`** (user decision): every start of a card on a team puts every member of the EFFECTIVE team in `auto` (`everyMemberInAuto`) before the run copies it, and so does whatever continues that run; the library team, the overlay and `teamBaseSnapshot` keep their modes. A team run that is no card's, a chat promoted to a team, and a thread a card was attached to keep their members' own modes.
- A later press continues the card's own run when it is a settled run of the same agent or team (as `Run.teamChild` names it), with the press's own words; else, after an interruption, a continuation note and never the brief; else the brief again, since the card may have changed.
- Run starters are `user`, `autopilot`, `manager`, `schedule`. Only `autopilot` meets the autopilot's gates; `schedule` keeps the approval its schedule names and takes the fire's id, never a folder. A chat opened by the last two is marked `startedUnattended` for good.
- **Attached cards** (`TaskLinkService`): a card linked to a run already working, marked `Task.runAttachedAt`; nothing is written to `worktrees.json` and the folder is never moved, committed or removed. `detach_task` undoes only such a link. A Run press continues the attached thread in its own folder: no worktree, no branch.
  - Refused: another project's card, a thread that already holds a card, a card a live thread holds (an archived one's is taken over), a card with a start request, a system chat, and an attach or a detach on an armed board from a chat not in `auto`. Both tools are auto-approved, so these refusals are their only gate; they are called only on the user's own words.
  - Attaching never moves a card into an armed intake and never wakes an idle thread (user decision), and an ending the thread already had never moves the card.
  - The autopilot continues an attached thread only when it asks nothing, and holds it BEFORE the cap.
  - Only the command center's manager may name another thread in `thread`: the schema lists it on its turn alone (`TaskLinkBroker.mayNameThread`), and the call checks the caller again and resolves the name on its roster, refusing an ambiguous or unknown one. Any other caller naming a thread is refused and links only its own.

## The autopilot

- A card's run holds a slot while it is live, and after its turn ended while a card of it waits on the user, work it left still runs, or its thread waits on the user's decision (`decisionStands`, twin of the renderer's `boardAttentionOf`). A card in `in_review`, `done` or `failed` holds none, though its agent may work: the queue's `active` is the slots, `working` every card an agent works, which the board marks and a delete stops.
- The queue is read on every tick, so read each run through `RunDao.queueFactsOf`, never a whole run row, and a board card only of a thread whose own row asks the user for something (`CommandCenterSlotHolds`): a card per finished thread took 12 s after a start on a 10 GB history.
- `refuseUnattended`: a chat not in `auto` may not put a card in an armed intake, change any card on an armed board (except the working run moving its own out of intake), set `approval: 'auto'`, or change a card's run configuration. The armed-intake rule is one util (`tasks/utils/armed-intake.ts`).
- A working run, in any approval mode, may move its own card to every column except a waiting one its project's armed autopilot starts from (`restartsFinishedCard`), where it would re-run itself. A paused autopilot (failure breaker, usage limit) still counts as armed.
- A cancelled card is marked `Task.stoppedAt` and never auto-restarted; only a Run press clears it. A worktree that could not be prepared is held for a while BEFORE the cap, then retried. A start refused for good (a 4xx other than 409) is held BEFORE the cap with no retry (user decision), in memory (`RefusedStartsService`): released by a change of the card or of the project's or team's run settings, a move out of the column (a Run press makes one), an autopilot switch, or a restart. Every `blocked` entry carries a `kind` (where the answer lies).
- A run ended by a spent usage limit never counts toward the failure breaker; it holds the project until the limit reopens (`Project.autopilotLimitUntil`). A person's press is not held.
- It takes no card from `done` or `canceled` (user decision): `AutopilotIntakeStatusSchema` refuses that intake on every write, and a project saved with it keeps the value and starts nothing (`takesCardsFrom`) while its screens ask for another column.
- On a stand it hands out nothing (`AUTOPILOT_OFF_ON_STAND`); a Run press still starts.

## Settling

- `TaskSettleService` observes only. A run completing moves nothing and writes no report; never automate that. The settle only maps `failed` → `failed`, `cancelled` → `todo` and an interrupted run → the project's intake column, and only for a card still `in_progress`. `run_deleted` clears the link, keeps the report and never touches the worktree.
- `work-finished` is announced only for a closed card with no run working and no live work outside a turn (`RunLiveWork`), re-checked when it is free. Right before the close the card and the run are read again: an archived run, a start in flight or a turn in flight skips both the close and the reap. The CLIs close gracefully, and the reap waits out the kill grace and stops only what `RunLiveWork` does not report.
- A card whose run starts or settles without the card moving is announced as `task_changed` with no `reason`, only on the live path, never from a reconcile, which every board load runs.
- Stop cause (`utils/stop-cause.ts`, twin of the UI's `writeStopCause`): read and deleted once at boot, before the reconciles. `crash` / `unknown` mark interrupted cards stopped (`TASK_INTERRUPTED`), a team run's only once the user declines it; after a `self-update` or `restart`, and for a team run after a `quit` too, the daemon continues the run and its card stays where it is. A chat's card after a `quit` goes back to the intake column, and the next start continues its thread without the brief.

## Board tools and files

- Board tools go to every endpoint holder; every write goes through `TasksService`, and run-owned fields are refused. `delete_task` is the one board tool the user approves in every mode but `auto`, and it refuses the card the calling run works.
- A command-center or analysis start request rides the card (`Task.startRequestKind`); only `manager` requests wake a manager.
- Files an agent names are copied onto the card only through `TaskFilesService.copyOnto`, opened by `openArtifactFile` over `cardFileRoots`, under the caps beside it; every refusal reaches the agent with its reason. A file the USER picks is bound by PATH, never copied, and deleting its reference never deletes the file. A copy geniro stored under the card goes with its reference, unless the description or report still shows it.
- A person's description edit quotes the text it started from (`expectedDescription`); the database compares and refuses `409 TASK_DESCRIPTION_CHANGED`, never the read before it.
- `GET /v1/tasks/:taskId/image` reads only the card's own folder and `cardFileRoots` of its run. Never widen it to the card's picked files: the route that picks them is open to a paired device, so a picked path would read anything.