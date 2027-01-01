---
description: Agent turns and off-turn work — held turn_complete, background commands and delegates, command-end wakes, sub-agent recovery
paths:
  - "apps/daemon/src/v1/agents/**/spawn-cli*"
  - "apps/daemon/src/v1/agents/**/chat.service*"
  - "apps/daemon/src/v1/agents/**/message-send*"
  - "apps/daemon/src/v1/agents/**/run-arrivals*"
  - "apps/daemon/src/v1/agents/**/fold-turn-complete*"
  - "apps/daemon/src/v1/agents/**/compaction-rows*"
  - "apps/daemon/src/v1/agents/**/open-delegates*"
  - "apps/daemon/src/v1/agents/**/open-shells*"
  - "apps/daemon/src/v1/agents/**/background-work*"
  - "apps/daemon/src/v1/agents/**/follow-up-background-work*"
  - "apps/daemon/src/v1/agents/**/*delegate*"
  - "apps/daemon/src/v1/agents/**/command-end-wake*"
  - "apps/daemon/src/v1/agents/**/subagent-recovery*"
  - "apps/daemon/src/v1/agents/**/chat-shells*"
  - "apps/daemon/src/v1/agents/**/failed-turn*"
  - "apps/daemon/src/v1/agents/**/shell-output*"
  - "apps/daemon/src/v1/agents/adapters/*.ts"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/v1/agents/**/turn-folder*"
---
# Agents: turns and off-turn work

In `utils/spawn-cli.ts` unless noted.

## Starting a turn

- **A turn never starts in a deleted folder**, and a removed worktree is never re-created (user decision). Every CLI turn, and Continue in terminal, takes its folder from `TurnFolderService.folderFor`: a gone one is replaced only by the work's own source (`movedFolderOf`: the card's folder, the repository root above a worktree, the project folder), never the home folder, `/`, `/Volumes` or a folder holding or inside Geniro's data folder; else `FOLDER_GONE`, moving nothing. The run is moved once (compare-and-set), its `startSha` dropped, and each conversation is owed one prompt line. A card's Run press puts it back in the worktree. A folder that exists but cannot be used refuses `INVALID_CWD` / `FOLDER_NOT_READABLE`. None of these is a pool hand-on.
- A turn frees its chat's slot before its ending is on the run row. Whoever takes the slot next waits for that write (`lastEndingWritten`), or the old `completed` lands over the new work, which then reads as done and is archived without a word.
- A chat's Stop ends a turn still being prepared (`startStops`): nothing is spawned, what it took from the run is put back, and it closes with a `turn_cancelled` row. An archive or delete in that window refuses the send instead: the run is read again right before the spawn (`goneWhileStarting`), and nothing is written for a run that is gone.
- What a message needs to know of its thread is read in slices, and a Stop, an archive or a delete can arrive between them, with no turn to end yet. Every read before the turn is claimed runs inside `arriving` (`utils/run-arrivals.ts`), and whatever ends a run's work first awaits `messagesArrived`, or the agent does what the user has just stopped. State read before those slices is read again after them (`ThreadRead.paused`).
- A stored session is resumed only if its CLI saved it: while the agent has never answered, `reopenableSession` asks the CLI and starts a new session for one it calls `unsaved`. Once it has answered, a lost session fails out loud, never starts over.
- A compaction's summary (`Run.pendingContext`) goes with every prompt until `showsPromptTaken`: a send that failed before the agent read it leaves the summary owed.
- The queue's own send (`waitForAnswer`) is refused `RUN_AWAITS_SIGN_IN` unless an account it could run on may work (`AccountSignIns.holdOf`; unread or unknown is never taken as working), and `RUN_AWAITS_ANSWER` while a card stands that a new turn would retire. A person's press is never refused for a sign-in, since one made outside Geniro is invisible until a turn works.

## Holding a turn

- A `turn_complete` is HELD while a delegate it launched is out (`openWork`), in our turn and in an off-turn stretch alike, announced as `turn_held`. A report ends the announcement at once; release the result on the last report, at `idle`, or at the silence deadline. For a CLI that announces session state, `idle` ends a held turn: do not reintroduce a grace timer after the last report.
- When the main thread speaks again, or a follow-up is delivered, the held segment is folded into whatever ending comes (`continuedSegment`), never dropped: claude's cost is a step of its session ledger, so a dropped segment loses its money for good.
- Backgrounded commands never hold a turn; only `unit === 'agent'` does, and `'other'` counts as a shell. A foreground unit is never announced as background work until a `backgrounded` patch arrives.
- These holds are what each adapter's `backgroundWork.agentNote` promises the agent: change a hold, re-check its note. Never put a hold's bounds in the note. `DELEGATE_HOLD_IDLE_MS` stays under spawn-cli's silence deadline.
- Every user-facing claude turn runs on a kept (`session`) process. Never send one back to a stdin-closed process: there claude holds back its own first result, waits on background commands too, and stops its agents after 10 idle minutes. A process spawned without the permission dialogue is respawned, never re-moded.
- A turn never settles on a continuation's result (`turn_complete.continuation`), unless the continuation absorbed this turn's prompt.
- The silence deadline does not run while a verdict is outstanding, nor while a waiting call to geniro's own tools is open (`HostCallWaits`, `AgentTurnHandle.pauseSilence`): geniro is what the CLI waits on. A full window starts when it ends.

## Follow-ups and Stop

- A follow-up written into a turn holds it until the CLI echoes it (`unconsumedFollowUps`). One the process dies with is reported `follow_up_dropped`. One the agent has read is `follow_up_taken`, on evidence only (claude's echo, codex's `userMessage` item, an ACP agent's first output under the prompt that carries it, never after a stop it did not confirm); for a message of the user's (`FollowUpMessage.fromUser`) it is a `message_read` row, twin of the renderer's `deliveryWordOf`. One untaken when the turn FAILS in a process that lives on is named on the error row (`untakenMessages`), which Retry leaves out, and reported dropped only if the process ends without taking it (`outlivedFollowUps`). One sent while the turn's own prompt is held is written right behind it, never ahead. A turn asked to stop refuses every further follow-up, or the message is steered into the stopping turn and lost.
- A message that would cancel background sub-agents (`subagentsAFollowUpCancels`, cursor) is never delivered unasked: `ask` answers `FOLLOW_UP_CANCELS_SUBAGENTS` and writes nothing, `cancel` is the user's confirmation.
- Any ending but a completed one keeps the unfinished message: the live tail is filed (`persistPartialTail`, `partial: true`) ahead of the ending's row.
- Closing a session under a stopped turn waits for that turn's own end, at most `TurnDriver.closeGraceMs`: claude's `result` line carries what the turn spent since the last poll. A stretch stopped between turns asks the cost first (`askFinalSpend`), within the same bound.
- Only `cancelRequested` settles `cancelled`. Any other signal settles `failed`, naming the signal. Closing the session of a process that has exited by itself never sets it, or the failure would read as a Stop.
- Stopping a foreground command (`ChatShellsService.killForeground`): attribute first (only this run's live CLI's processes, never the CLI itself), then only what its session recorded for that call while any of it runs (two commands written alike cannot be told apart by text), then match, then signal the whole tree; write nothing. A detached command's Stop never matches across the whole table (`daemon-run-processes.md` → Kills). While codex still reports a command running, a match that finds nothing means Stop says it cannot tell which process it is and keeps the row.

## Work between turns

- Between-turn events (`handleBetweenTurnEvent`) are persisted exactly like in-turn ones, and a settled run goes back to `running`. Exceptions: a CANCELLED run stays cancelled (rows still written), and a run whose `running` this path did not write is left alone. `restatesRunAsWorking` lists the rows that never flip it back; `context_progress` never does. An unbracketed delegate's rows take a lease (`DELEGATE_ROW_LEASE_MS`), not a latch.
- `late_work_ended` (no row) ends an off-turn stretch the way a terminal event does. Only the adapter knows its turn ended, so only it emits it. The chat runs it after the between-turn handlers already in flight and drops it when a main-thread tool call arrives after it.
- An off-turn stretch of a team member holds its run open as a sub-turn does (`holdRunForStretch`), so a run never reads `completed` while a member works. One inside a call still open with its turn over ends on the CLI's own terminal row, else on a `turn_complete` with no usage, never on a status row, which would end the call.
- A session close restores the badge (`settleAfterSessionClosed`), except during shutdown. A process dying on its own is a close too.
- Every finished compaction is one row; with no summary the daemon writes `COMPACTED_WITHOUT_SUMMARY`. Delegate compactions are skipped.

## Background commands

- `shell_open` / `shell_info` rows record detach and end. `announceShellWork` runs BEFORE `announceDelegateWork` and announces once per unit. A settle for a shell this process never opened writes nothing.
- A command call the CLI never answered when its process died under the turn (not a Stop) is answered `CUT_OFF_COMMAND_RESULT` ahead of the turn's ending.
- A delegate's own detached command gets no shell row; while one runs, the delegate's `completed` settle is held, not announced, since claude reports a delegate completed at each turn end and restarts it when the command reports. If the process ends first the held settle is announced `stopped`; if the delegate starts again it is dropped.
- cursor's three shell facts, each declared in its adapter's config with the measurement:
  - it reports a backgrounded command FINISHED (`unreportedDetachReason`), so `sweepDetachedShells` checks answered execute calls against the CLI's own record, else by text in the table under the CLI, polling only while something is out;
  - it sends nothing while it waits on a command it detached (`silentWaitReason`), so a quiet turn with such a command alive is announced `turn_held` with `unit: 'command'` and takes extra silence windows. Never read the agent's prose for this. Known limit: a model thinking past the window over a dev server reads as waiting;
  - it tells its agent nothing about a command that ends after the turn (`lateEndWakeReason`), so `CommandEndWakeService` gathers the ends into ONE host wake. Never behind a running turn, never once any turn of that conversation started, never for a command the user stopped, a callee conversation or an end that conversation's last turn already covered, never after the user's Stop, an archive or a delete (a wait under way is dropped, `forgetRun`), and never past `MAX_COMMAND_END_WAKES` in a row without the user. The exit code comes only from a record that ended after this call was made, never from an earlier run of the same line.

## Retry

- Retry answers ONE error row (`utils/failed-turn.ts`), never the newest user message: it sends what that row's turn was asked, or, for a turn geniro started, the prompt held in memory. The row it opens carries `retryOf`; a turn that finished or a row already tried is refused `RETRY_STALE`. A press on a card with a hidden field is never sent again, whatever it sent: Retry, Resend and a trusted folder all refuse `RETRY_NEEDS_SECRET` (`assertNothingWithheld`) and leave the card as it is; the user asks the agent to show it again. A row's `withheld` says so (`false`: a mask the user wrote). Never work out from names or values whether a press carried a hidden one. A press stored without the key (an older build, a team) is refused once its envelope holds the mask.

## Delegates (sub-agents)

- A background delegate's ending for cursor is written by the daemon from the delegate's own transcript (`cursor-delegate-transcript.utils.ts`): found by its brief, among transcripts born after the launch and claimed by no other delegate. A resumed one is the old file whose latest user message is the new brief, and the delegate it continues closes `stopped`, never recovered. A turn ending closes nothing it can watch: do not reintroduce a turn-settle closer. A turn with watched delegates holds, then wakes the agent with their reports (`holdForDelegates`, `MAX_DELEGATE_WAKES`). codex sub-agents close on whichever ending arrives first.
- A session close marks every delegate still out `untracked` with `trackingLost: 'process-ended'`; the user's Stop closes them `stopped` (the session holds the cause, `noteCloseCause`, so every writer agrees). The open set is folded from durable `subagent_info` rows, ranked like the renderer's `subagentBlockStatus` (twin). An outcome-less ending reads `untracked` only while its recovery ref stands. The delegate's OWN turn ending decides; a chat's run status describes only its latest turn.
- `SubagentRecoveryService` reconciles untracked delegates on a run's join, on new loss evidence and after boot, with a bounded number of attempts and no retry of what it gave up until a newer row appears. `AgentAdapter.recoverSubagent` reads existing state only; missing evidence stays unknown. Recovery never starts work and never overrides a live outcome.
- A bracketed delegate's off-turn steps are not the run working (`BackgroundWorkCounts.isDelegateOut`). A team run's stranded delegates and shells are closed by the EXECUTOR (`closeStrandedWork`), ahead of its terminal row, each close carrying its open row's member AND call id.
- `workflow_info` rows come only from roster-bearing `task_progress` lines; the anchor is emitted at `task_started` (the only line carrying the name).
