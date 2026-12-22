---
description: Projects and tasks — a run's project, project chats, the task board and its runs
paths:
  - "apps/daemon/src/v1/projects/**"
  - "apps/daemon/src/v1/tasks/**"
  - "apps/daemon/src/v1/teams/**/project-chat*"
  - "apps/daemon/src/v1/teams/**/task-board*"
  - "apps/daemon/src/v1/agents/**/host-board*"
  - "apps/daemon/src/v1/agents/**/project-*"
  - "apps/daemon/src/v1/mcp/tools/board/**"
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

## Cards

- `Task.folder` null means INHERIT the project's folder, resolved at read sites. Never snapshot it at create.
- `create_task` defaults a new card to `backlog`; never default one into an intake column — an armed project starts an agent on it within seconds.
- `Task.position` is allocated past the column's live max, never from a count; only `reorder` renumbers. A card whose start failed goes back to its position, except the autopilot's, which goes to the end so the next card is handed out.
- Module direction: `TasksModule` imports `ProjectsModule`, never the reverse; the queue split lives in `v1/tasks` because of that. No cascades: `ProjectsService.remove` deletes tasks itself.
- **Blocked by**: cards of the SAME project; a loop, itself or an unknown card is refused `TASK_BLOCKED_BY_INVALID` with nothing saved. While armed, the queue holds a card with a blocker not in `done`; a Run press is never refused for it (user decision).
- A delete is announced `task_changed` with `reason: 'deleted'`, and the board prunes the card's worktree off it, keeping a dirty tree and the branch.
- A reported merge moves only a card still `in_review`, only for a URL its run captured.
- Label instructions go into `Run.taskInstructions`, separate from `customInstructions` (forget must not purge them), re-resolved on resume.

## A card's run

- **The daemon runs no git.** The run works where the daemon reads it, never where a caller says: the worktree main cut for the card (`taskRunFolder`, twin of main's `WORKTREES_DIR_NAME`), else the card's folder, else its project's. The start route is desktop only; a paired device presses Run through Electron main.
- `Task.runId` and `Run.taskId` are written together or not at all; `abandon` deletes the run it created. Two start guards: `TasksService.claimStart` and `assertNotAlreadyRunning`.
- **A card's team runs in `auto`** (user decision): every start of a card on a team puts every member of the EFFECTIVE team in `auto` (`everyMemberInAuto`) before the run copies it, and so does whatever continues that run; the library team, the overlay and `teamBaseSnapshot` keep their modes. A team run that is no card's, and a thread a card was attached to, keep their members' own modes.
- A later press continues the card's own run when it is a settled run of the same agent or team, with the press's own words or a continuation note, never the brief again.
- Run starters are `user`, `autopilot`, `manager`, `schedule`. Only `autopilot` meets the autopilot's gates; `schedule` keeps the approval its schedule names and takes the fire's id, never a folder. A chat opened by the last two is marked `startedUnattended` for good.
- **Attached cards** (`TaskLinkService`): a card linked to a run already working, marked `Task.runAttachedAt`; nothing is written to `worktrees.json` and the folder is never moved, committed or removed. `detach_task` undoes only such a link. The autopilot continues an attached thread only when it asks nothing, and holds it BEFORE the cap. Both tools are auto-approved and called only on the user's own words.

## The autopilot

- A card's run holds a slot while it is live, and after its turn ended while a card of it waits on the user, work it left still runs, or its thread waits on the user's decision (`decisionStands`, twin of the renderer's `boardAttentionOf`). A card in `in_review`, `done` or `failed` holds none.
- The queue is read on every tick, so read each run through `RunDao.queueFactsOf`, never a whole run row.
- `refuseUnattended`: a chat not in `auto` may not put a card in an armed intake, change any card on an armed board (except the working run moving its own out of intake), set `approval: 'auto'`, or change a card's run configuration. The armed-intake rule is one util (`tasks/utils/armed-intake.ts`). A working run may move its card only to `TASK_AGENT_OWN_STATUSES`.
- A cancelled card is marked `Task.stoppedAt` and never auto-restarted; only a Run press clears it. A worktree that could not be prepared is held for a while BEFORE the cap, then retried. Every `blocked` entry carries a `kind` (where the answer lies).
- A run ended by a spent usage limit never counts toward the failure breaker; it holds the project until the limit reopens (`Project.autopilotLimitUntil`). A person's press is not held.
- On a stand it hands out nothing (`AUTOPILOT_OFF_ON_STAND`); a Run press still starts.

## Settling

- `TaskSettleService` observes only. A run completing moves nothing and writes no report; never automate that. The settle only maps `failed` → `failed` and `cancelled` → `todo`, and only for a card still `in_progress`. `run_deleted` clears the link, keeps the report and never touches the worktree.
- `work-finished` is announced only for a card in `done` with no run working and no live work outside a turn (`RunLiveWork`), re-checked when it is free; it closes the run's CLIs gracefully and stops only what `RunLiveWork` does not report.
- A card whose run starts or settles without the card moving is announced as `task_changed` with no `reason`, only on the live path, never from a reconcile, which every board load runs.
- Stop cause (`utils/stop-cause.ts`, twin of the UI's `writeStopCause`): read and deleted once at boot, before the reconciles. `crash` / `unknown` mark interrupted cards stopped (`TASK_INTERRUPTED`), a team run's only once the user declines it; `quit` / `self-update` / `restart` continue unattended, so the card stays where it is and no brief is sent again.

## Board tools and files

- Board tools go to every endpoint holder; every write goes through `TasksService`, and run-owned fields are refused. `delete_task` is never auto-approved and refuses the card the calling run works.
- A command-center or analysis start request rides the card (`Task.startRequestKind`); only `manager` requests wake a manager.
- Files an agent names are copied onto the card only through `TaskFilesService.copyOnto`, opened by `openArtifactFile` over `cardFileRoots`, under the caps beside it; every refusal reaches the agent with its reason. A file the USER picks is bound by PATH, never copied, and deleting its reference never deletes the file.
- `GET /v1/tasks/:taskId/image` reads only the card's own folder and `cardFileRoots` of its run. Never widen it to the card's picked files: the route that picks them is open to a paired device, so a picked path would read anything.
