---
description: Teams and passes — the team store, project differences, member health, the one lead, stage passes
paths:
  - 'apps/daemon/src/v1/teams/**'
  - 'apps/daemon/src/v1/agents/**/item-seq*'
---

# Teams and passes

`v1/teams/` (library: `*.team.yaml` under `<userData>/teams/`).

## The library

- Every library write (`TeamStoreService`), and one made outside the app (`TeamLibraryWatcher`), publishes `teams_changed {slug}` once for every team it changes, those of a changed agent or base included. Agents, inheritance and what a write takes apart: `agents-library.md`.
- A save may quote the `hash` it was read at (`baseHash`); a file changed since is refused `409 TEAM_CHANGED`, never overwritten: the builder's autosave, an approved `propose_team` card and an analysis's change all write the same file.
- Teams written as node graphs are read through `teamFromWorkflow` wherever one is read (old files, run snapshots, recorded versions, standing cards, imports) and never rewritten in the database.
- Member setup health (`TeamHealthService`, `utils/member-health.ts`): the cheap path reads only cached facts, never a dial; `probe=true` is the open team page's only. A red problem refuses a run start `TEAM_NOT_READY`; amber ones never refuse. A missing CLI is red only for the member the run starts with, with no pool member to fall back to. Sign-in is the renderer's (Electron main's probe).

## What a project runs

- `startRun` places the run first, then takes the team that slug means in the project (`TeamOverlayService.effective`): the project's own team based on it, or the shared one. Everything the run reads takes that effective team, its member rows included; versions, restores and drift read the base snapshot only (`baseTeamSnapshotOf`), so every project's runs stamp the shared version.
- Precedence of a setting: the member's own difference, then `allMembers[<cli>]`, then the value below. Another `agent` clears the CLI-bound fields; another model drops the `contextWindow` and `modelParameters` below; `pool`, `mcpDisabled` and `mcpAllowed` replace the whole list. `allMembers` never changes a pool set for the member, and another `agent` keeps the MCP switches and the approval mode. Stages take no project addendum (user decision).
- Any fault in assembling a team (a file that cannot be read, no lead, two teams for one name) refuses that run and holds that card in `blocked`, in one short sentence, with the path and parser line in `fields[detail]`, never in the sentence. It never fails the read of the whole queue.
- The tools and the wire still call a based team's differences an "overlay".
- A project's agents and teams go with it, after a backup.

## A pass

- Every team runs with one lead, the trigger's member (`triggerMemberId`); a pass starts only the lead, and every other member is call-only. There is no DAG walk, no hand-off and no mode: `team-version` keeps a constant `mode: 'lead'` so older versions hash as they did, and a `handoff` row in history is drawn and ignored. A new pass resets only the lead, and the pass-end `skipped` sweep touches only members still `pending`.
- Every member of a saved team may call every other member; who may call whom in a chat that agents joined: `agents-library.md`. `calleeSummary` is the one line a caller sees about a callee: label plus its public `role`, never its `instructions` or `character`. A call up the chain the caller answers is refused `CALL_UP_THE_CHAIN`; the depth cap of 3 stays.
- Every turn that answers a call carries `ANSWERING_A_CALL`, whether or not it can call; `ANSWERING_WITH_CALLS_OUT` in the "May call" block and in `call_agent`'s description must agree.
- Node settings are resolved once at run start. An unusable `configDir` or `effort` is dropped with a system row (`DroppedNodeSetting`), never passed on or dropped silently.
- A pass leaves its processes running. The user's Stop ends every one of them (`closeStoppedRun`): a kept process would go on under a run that reads stopped. A shutdown's cancel closes none.
- Team rows take seq from the shared `ItemSeqAllocator` (a kept process writes between passes).
- A message into a live pass waits for a lead whose turn is about to begin (`startingTurns`, `drivesStarting`) instead of being refused, and reads everything again after the wait, awaiting nothing between its last read and the delivery, so no second lead turn opens. A Stop during the wait refuses it, never opens a turn.

## Restart continuation (user decisions)

- After a `self-update` or `restart`, and for a team run after a `quit` too, the boot reconcile keeps the run `running`, writes its boot row with `continues: true` and records what was cut off in `Run.restartContinuation` (never on the wire): own turns, open calls, calls closed failed, stopped monitors and stopped background commands.
- `RestartContinuationService.drain` clears each record first and then continues it after listen, or a second stop would send the work twice (a run still busy gets its record back, held if it was held): a team in ONE pass through `walkAgain` (never `sendMessage`), the lead only when its own turn was cut off or it owns what stopped, each call through `CallBroker.resumeCall`; a chat through a host turn. Each conversation hears one short `[geniro]` message (`restartContinuationPrompt`); the user's message is never re-sent as a row or a turn of its own. Unless the CLI's own store proves by id that the chat's or the lead's session holds the message its cut-off turn opened with (`untakenMessage`, `sessionHoldsMessage`), that note carries its text and pictures and says it was sent once: delivered at least once, never twice without telling the agent. A message with a `deliveryId` is never given by itself: only its Resend sends it. A stop during a card answer's hand-over leaves both its row and a "not sent" one; both name the card (`cardIds`; `answersCard`, or no card on a row of several answers, in rows of betas 150 to 153), and the pair is left to Resend. A press on a card with a hidden field is never repeated (`hidesCardValue`): the note asks the agent to show the card again. If the user already started a pass, the calls go on inside it and the lead gets a note, never a second turn; a conversation that cannot be reached is owed the news on its next turn. A continuation that cannot start ends the run (`abandonRestartContinuation`).
- After a `crash` or `unknown` stop nothing is resent without a choice: a team run's record is `held` through every later boot until the user continues it (the start-up dialog, or writing into the run, which is never refused while that pass starts) or declines it; Stop declines. A chat is not continued.
- A member holding a standing card is left to its answer; archived and cancelled runs are never continued. A run not started by this profile is never reconciled or continued, and on a stand nothing continues (`apps/daemon/AGENTS.md` → Whose runs these are).
- A conversation that is not continued gets a warning row and its next turn a note naming the background commands the stop ended.

## Changing a running team (`changeRunTeam`)

- A change writes `Run.teamSnapshot` and `Run.teamDeparted`, never `teamBaseSnapshot`, refused when the snapshot moved since the card's `baseHash`. The newest pass takes it at once in place (`liveRosters`); a removed member stays in the snapshot so its rows resolve, and finishes the call it is answering.
- A resumed claude or codex session keeps the instructions it started with, so a hash of what each conversation last ran under is kept (`Run.conversationInstructions`) and the first resumed turn that differs opens with the new text (`changedInstructionsNote`).
- A member's agent, model, effort or profile (`utils/run-member-settings.ts`) is taken at its next turn's start, never mid-turn: the same session resumed, carried to another profile, or a fresh one with the transcript for another CLI or a carry the CLI refused, with a row saying why. A member with a pool goes back to pool member 1, the one whose settings were changed (`setOwnPoolMember`). Known limit: call threads a moved member answered keep their recorded sessions.
- **Chat teams** (`teamOrigin: 'chat'`, `teamId` `chat:<runId>`): a chat promoted in place; `'agent'` (`agent:<id>`) is a chat with one saved agent, whose own page is the chat's. Readers keyed on a library slug skip it: no team version, no team in usage, memory or knowledge.
