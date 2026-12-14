---
description: Chats page — run status vocabulary and settling, live clocks and turn time, the context ring, money and model price display
paths:
  - "apps/ui/src/renderer/chats/run-status*"
  - "apps/ui/src/renderer/chats/settled-status*"
  - "apps/ui/src/renderer/chats/use-chat-run*"
  - "apps/ui/src/renderer/chats/use-run-state*"
  - "apps/ui/src/renderer/chats/run-state-readouts*"
  - "apps/ui/src/renderer/chats/durable-transcript*"
  - "apps/ui/src/renderer/chats/live-text*"
  - "apps/ui/src/renderer/chats/live-row*"
  - "apps/ui/src/renderer/chats/live-words*"
  - "apps/ui/src/renderer/chats/geniro-tool*"
  - "apps/ui/src/renderer/chats/agent-activity*"
  - "apps/ui/src/renderer/chats/turn-duration*"
  - "apps/ui/src/renderer/chats/use-chat-totals*"
  - "apps/ui/src/renderer/chats/chat-header*"
  - "apps/ui/src/renderer/chats/chat-context*"
  - "apps/ui/src/renderer/chats/context-*"
  - "apps/ui/src/renderer/chats/team-root*"
  - "apps/ui/src/renderer/chats/composer-shelf*"
  - "apps/ui/src/renderer/components/model-price*"
  - "apps/ui/src/renderer/stats/stats-format*"
---

# Chats — run status, clocks and the context ring

**Run status:**

- `RunStatusKind` and `RUN_STATUS_META` (`chats/run-status.tsx`) are the one vocabulary for every surface. A spinning glyph (`RunStatusIcon`) steps through the frames of one picture (`.spinner-frames`), never `animate-spin` on its SVG, which restyles the whole page every frame (measured: a thread list of working rows kept the renderer busy).
- A thread's status in words is `threadStatusPhrase` (`chats/run-status.tsx`, read from the display status, `awaiting`, open commands, monitors and the activity phrase): the chat header's pill, the command center's card chip and glyph (`cardRunStatusOf`) and the manager's pull-request groups all say it (what the run waits on is `threadWaitsOf` over its row), every agent's row and card says it too (`agent-standing.ts`, `.claude/rules/ui-chats-calls.md`), and the chat-list row says the same words lower-cased (`threadRowPhrase`), a working one its activity. The phone header's status line keeps the state whole and lets the clock and the spend drop out whole where they have no room. Only what the board alone knows (Awaiting reply, Waiting on you) is the card's own word; never spell a thread status anywhere else. A surface that holds a run row and no live plane (the command center's cards, counters, working-threads tile and pull-request groups) reads it through `runRowStatus`, `displayRunStatus` over the row's own facts, so a thread reads there as its chat-list row does.
- Every surface re-reads after a reconnect (`DaemonClient.onReconnect`), and the client raises the same resync when the page comes back after `RESYNC_AFTER_HIDDEN_MS` hidden or the network comes back (`online`): a socket that dropped reconnects, one that still reads connected fires the listeners, so a lost announce never leaves a stale status standing. The open thread's working state is read again there too (`workingUnknownRef` in `use-chat-run.ts`): a turn that started while the socket was down raises Stop once the listing and the replay are both in.
- `held` and `needs-input` are derived in the renderer and never stored. There is no `idle`.
- A re-opened thread's badge, header, rings and dock count an open card from the daemon's state only once this opening has read it again (`useRunState`'s `fresh`), and the window's own cards only once this opening's rows have landed too (`openedRunId`); until then the row's `awaiting` alone applies. The daemon's list holds every card still open, deferred and standing ones included, so a window card at or before the read's `throughSeq` that it does not list is closed (`requestsClosedOnDaemon`); a card drawn after the read is the window's to judge.
- A team run the daemon holds after a crash (the start-up dialog's list, `useHeldRuns` → `heldRunIds`) reads `needs-input` with `waiting for you to continue it` (`RowAwaiting` `continue`) in its row, its header and the waiting readings, never as working, and a call card reads its held `continues` row (`held: true`) as stopped until a later row reopens it; the list is the daemon's, read once per daemon and again on a `run_status` of a listed run, so a run continued or stopped elsewhere leaves it, and it empties once the dialog is answered.
- A team run's badge stays `running` while anyone in it works, its leads idle or not; once nobody does it reads what the run waits on (`RunDto.callsWaiting`, the daemon's word: `monitor` → `monitoring`, `commands` and `agents` → `held`, `sub-agents` → `running` worded Waiting on N sub-agents), on every surface and never in the readings the notification rules watch. A run whose only open call is stalled waits for agents: its lead does, and nothing in it works. The readings the notification rules watch read a `running` team run whose leads have all ended their turns (`rootsIdle`) as `completed` (`teamLeadsDone`), and that run's ending is not held for a settle (`notificationSettling`): the Manager's reply is announced while its calls run on, unless the idle announce carries `hostTurn` (a turn only a running monitor's output woke that ends with a monitor still running), which counts as a quiet ending like a settle's. That announce carries the turn's own words (`summary`, `answered`); one with none, as for a lead held for its sub-agents, reads "The turn finished.", since `use-chat-run.ts` forgets the last ending's words and `answered` as soon as the run or a lead goes back to work. The daemon marks it unread on the same transition (`readAttention`, `rootsWorking` dropping to 0 over a `running` run), and announces a pass's terminal status before its leads go idle, so a pass ending is never read as a reply.
- `displayRunStatus` applies a fixed rank order. A background sub-agent out (`subagentsOut`) reads `running` over a held or a `completed` row; a background command out (`shellsRunning`) reads `held` over a `completed` row. Neither is passed to the notification readings (`agentRunStatus`, `unfocusedAgentStoppedStatus`), which the notification rules watch.
- `BlockStatus` is never printed verbatim. Translate it through `RUN_STATUS_OF`.
- `settled-status.ts`: only a live terminal item mirrors its status onto the run row. A replay takes one reading from its last item that is not after-turn bookkeeping (`replayTail`, `reconcileFromTail`): a late command or delegate ending, a button outcome, geniro's compaction row (`conversationReplaced`), which the daemon writes after the compaction turn's end, or a relayed thread question's card rows (`approval_request`, `unanswerable`, and the `approval_verdict` whose request is among the rows in hand, all of `thread_question`).
- A `turn_complete` stamped `insideTurn` is not terminal. Never mirror it.
- `RunStatusEvent.noTerminalItem` lets `use-chat-run.ts` end `streaming` and drain the queue.
- A settle arriving after the open run's live terminal row ends `streaming` too, without a second drain (`liveTurnEndedRef`): a stray `running` can land between the two. After-turn bookkeeping rows (`isAfterTurnBookkeeping(item, rows)`, including the thread-question card rows above) do not count as the run resuming. Only `thread_question` is such a card: a propose_team, run_team or browser card can start a turn in the chat, so its rows are the run's own.
- A run settling is a moment, not a flag. `settleMomentOf` reads the last terminal item first and the row's `updatedAt` only as a fallback. `subagentSpokeSince` and `taskCardIsLive` use that moment. A sub-agent's own status (`subagentBlockStatus`) reads no run state at all: its rows, else the daemon's whole-conversation reading (`daemonSubagentReadings` + `applyDaemonReadings` in `durable-transcript.ts`), which is the only place a missing ending is resolved.
- A null activity means "working, nothing named". Both live rows fall back to the one `STANDING_ACTIVITY`. `WORKING_WORDS[0]` is its twin.
- The working line names the tool call the run is in (`toolActivityLabel`, `utils/tool-activity-label.ts`, stored when the call opens): geniro's script tool by the description its caller wrote, another geniro tool as `running <short name>`, any other tool as its CLI name.
- The activity phrase is also on the run snapshot (`RunDto.activity`: the phrase the run's announces left standing, `AgentEventBus.activityOf`, null unless running), and every listing seeds the activity map from it, so a window opened or reconnected mid-turn reads what the run does instead of "Working…". A held turn's working line names what it waits on (`heldWaitPhrase` over `holdingUnit`: sub-agents, background commands), and a held row with no phrase says so too (`heldActivityOf`). A turn whose open calls are all sub-agent launches reads `waiting on N sub-agents` (the daemon's phrase), and a chat's agent card says the same.
- Live clocks count from durable-row timestamps, never from their own mount.
- A finished reasoning row shows how long its stretch lasted (`ThoughtFor`, on the standalone bubble, a turn block's inline row and a folded run of steps, summed) from the daemon's `thoughtMs` (`PartialStreamService.thoughtFields`: claimed once by the reasoning row the stretch became, spent by any other row of the agent's own), never a duration the renderer guesses; a row without it, or under a second, shows none. A live row under the key of a call whose card has settled with its callee not working (`finishedLiveCalls` in `withLiveText`) is not drawn.
- The chat live-plane key is `CHAT_LIVE_KEY` (`liveTextKey`), never the daemon's owner key `agent`. Node id is the discriminator.
- `chats/geniro-tool.ts` is the one place host tool names are matched. A composing card of an unknown kind draws nothing.
- While a turn runs there is one clock, the worked total, and no second elapsed-time readout beside it.
- A chat's open turn starts at the user's message, else at the agent's first reply, reasoning or tool call after the last ending (a stretch the CLI runs by itself; `opensOffTurnStretch`, twin of `ItemDao.openTurnStartedAt`), moved back to when the daemon saw it wake (`RunStateDto.turnStartedAt`, `withDurableChatTurn`). Its holds, ended and standing, are the daemon's (`turnHeldMs`, `turnHeldSince`); the live announce stands in only while the re-read is out.
- Turn duration uses the CLI's own figure where one exists. A thread total is the sum of its turns, never `updatedAt - createdAt`.
- A team's header clock (`clockMs`) is one formula for any number of open turns: the union of working stretches minus `pausedSpans`, the time a card waited on the user with no background shell or delegate running. Both come from the daemon's totals route (`utils/active-spans.ts`). A turn counts up to its ending whether it finished, was stopped or failed, so stopping a call never takes time off the clock; only a turn a boot closed is left out. It is re-read when the run's `awaiting`, shells-out or delegates-out flip, or a row they are folded from lands (`movesPausedSpans`). Never fold them from loaded `items`.

**The RING is drawn from three sources** in strict recency order (`chatContextFigures`): the live delta, then `Run.contextTokens`, then the last settled turn of the loaded transcript. `useContextReadings` is the last fallback.

- Read the live value directly, never through `agents[0]`.
- `rememberRunContext` mirrors live readings onto the run-row copy, only when the value changed and is positive.
- A team's composer ring is its lead's (`rootAgentOf`, the trigger's member). Otherwise it is null.
- A member's ring order is `cardContextOf`. The nodes route is fetched on run open, on reconnect (`reconnectNonce`) and when a turn's end arrives (`arrivalMarks`), and its map is cleared on entry.
- A geniro-performed compaction (cursor) invalidates earlier readings. It resets the fold (`endsContextHistory`), clears the live plane and the mirrored row, and the ring shows empty with `awaitingReading`.
- The context panel is fetched on open and never polled. On a team run every readout branch carries `memberId`.
- Category colours are assigned by position, never by name.
- Money goes through `formatUsd` (a bound, for columns), `formatExactUsd` (an exact value, for standalone figures), `formatShortUsd` (`$12.3k`, where a phone line has no room), `formatUsdRate` (a price per million tokens) or, for chart ticks only, `formatUsdAxis` (`stats/stats-format.ts`). Never add another format. A figure nothing measured is a dash or omitted, never `$0.00` or `0`.
- A model's list price is drawn by `components/model-price.tsx` alone (`ModelPrice`, or `modelPriceText` where only a string fits, a menu row's `hint`): from the reading's own price (`AgentModel.price`, `UsageGroup.price`, `ChatMetricsDto.modelPrice`), else `useModelPrice` / `useModelPrices` (`GET /v1/agents/model-price`, shared per client, agent, model and profile for a few minutes; the daemon's catalog is what refreshes hourly). A narrow row (an agent card, a pool slot, the waterfall's By model table) draws it `compact`. A picker row's `title` carries `modelPriceTitle`. An unpriced model draws nothing.
