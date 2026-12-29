---
description: Host tools — an agent's buttons: publish_action and remove_action, stop and command actions, presses in chats and team runs
paths:
  - "apps/daemon/src/v1/agents/**/action-*"
  - "apps/daemon/src/v1/agents/**/action.broker*"
  - "apps/daemon/src/v1/agents/**/chat-actions*"
  - "apps/daemon/src/v1/agents/**/host-action*"
  - "apps/daemon/src/v1/teams/**/team-actions*"
  - "apps/daemon/src/v1/mcp/tools/publish-action/**"
  - "apps/daemon/src/v1/mcp/tools/remove-action/**"
---

# Host tools — agent buttons

`publish_action` / `remove_action` (`ActionBroker` → `ActionPublishService`).

- Append-only `action` / `action_outcome` rows, never edited. `ChatActionsService` is their one writer and holds the per-run lock every publish, press and dismissal takes. The live set is folded from the whole run (`utils/action-fold.ts`) and served as run state's `actions`, never folded by a client.
- An outcome counts only against the publish seq it names, so a press of a republished button is refused `409 ACTION_CHANGED`. An id is scoped to its publishing conversation. Labels refuse controls, format characters and line separators; the card shows a message's exact text before it is pressed.
- Press and dismiss carry no desktop-only guard. A message press on a busy chat answers `RUN_BUSY` with nothing written, and the renderer presses again (`ui-chats-cards.md`). A button or card press whose `clientMessageId` a user message already holds is refused `409 PRESS_ALREADY_TAKEN` before anything else is judged (`utils/press-taken.ts`), so a repeat after a lost answer sends and records nothing.
- A press in a team run goes to the lead, never the publisher's own conversation, prefixed with who published it. Who published sits inside `publisher`, never at the row's top level, so the rows stay in the run's own flow. A button published inside a call is named in its and every running ancestor's envelope.

## Stop actions

- Resolved at publish by `ActionStopService`, always one-shot: a shell id names one of the publishing MEMBER's open shells, matched among the run's `stopCandidates`; a pid must itself be a candidate. An ambiguous match is refused. Each target's pid, start time and masked command are recorded.
- A press claims the button under the lock, stops OUTSIDE it through `stopRecorded` (what the target started is stopped with it), and records `stopped` or `failed`; a failure keeps the button live unless it was removed or republished meanwhile. Known limit: the command text is all that ties a shell to a process, so the card shows its command line first.

## Command actions

- Checked at publish: argv tokens with no control, invisible or bidi characters; an existing absolute `cwd`, canonicalized and resolved again at the press, where a folder that now leads elsewhere fails the run (the user confirmed the one shown); a bounded timeout. Nothing runs until the user confirms a dialog showing the exact argv and cwd, on the desktop and the phone alike.
- A press takes its slot and writes the `running` row under the lock, so a second press answers `ACTION_BUSY`; one arriving while the run is being archived or deleted is refused `RUN_ARCHIVED`. The command runs OUTSIDE the lock through `runManagedCommand`: argv only, `buildChildEnv`, `runTagEnv`, its group ended on exit. The output tail is masked before it is cut. The finish row is written whenever the run still exists.
- Archive, delete and shutdown abort running commands (`ActionCommandRegistry`); one aborted ends `interrupted` and the agent is not told. `ActionOutcomeSweep` (boot) writes `interrupted` for every one a prior daemon left `running`.
- `notify_agent` delivers the exit and the output's tail inside a fence with a random id, after a line saying it is the command's output and not the user's words.
