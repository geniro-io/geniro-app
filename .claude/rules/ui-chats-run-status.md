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
  - "apps/ui/src/renderer/chats/screen/use-thread-activity*"
  - "apps/ui/src/renderer/chats/screen/use-thread-notices*"
  - "apps/ui/src/renderer/chats/screen/use-agent-roster*"
---
# Chats — run status, clocks and the context ring

## One vocabulary

- `RunStatusKind` / `RUN_STATUS_META` (`chats/run-status.tsx`) are the one status vocabulary. A thread's status in words is `threadStatusPhrase` (lower-cased by `threadRowPhrase` on a chat-list row, cut to a few words by `threadStatusShortPhrase` in the phone's header); an agent's is `AgentStanding` (`ui-chats-calls.md`). Never spell a thread status anywhere else; only what the board alone knows (Awaiting reply, Waiting on you) is a card's own word. `BlockStatus` is never printed verbatim (`RUN_STATUS_OF`).
- Where a thread stands (band, tone, word, whether it counts as Working) is `threadStateOf` (`chats/thread-state.ts`) on every surface; `thread-state.spec.ts` feeds them the same threads. Working counts a thread that works or waits on a command, a monitor, a script call or its own sub-agent (user decision 2026-12-19); neither a monitor nor a command has a band of its own.
- A surface with a run row and no live plane reads it through `runRowStatus`.
- A finished, unheld turn waits on nothing it merely left running: its words are `3 commands running` (`leftCommandsOf`), and a monitor, a sub-agent or a held turn outranks them with `Waiting on …` / `On a monitor` (user decision 2026-12-30).
- `held` and `needs-input` are derived in the renderer, never stored; there is no `idle`. `displayRunStatus` applies the one rank order.
- What the run waits on after its turn (`subagentsOut`, `shellsRunning`, `scriptWaits`, `monitorsStopped`, `callsWaiting`) is the daemon's word, and is never passed to the notification readings (`agentRunStatus`, `unfocusedAgentStoppedStatus`). A stopped monitor the agent has not heard of reads Monitor stopped, never Done.
- A team run stays `running` while anyone in it works. The notification rules read one whose leads have all ended (`teamLeadsDone`) as `completed`, so the Manager's reply is announced while its calls run on; an announce carrying `hostTurn` is a `monitor` event when it carries the agent's words, else a quiet ending.
- Every spinning glyph is the one `Spinner`; nothing but a refresh icon turns by `animate-spin`, which repaints the whole page every frame (`components/ui/spinner.spec.tsx` scans for it). On iOS the arc itself turns by a CSS transform (`.spinner-frames` under `@supports (-webkit-touch-callout: none)`): WebKit advances an animated picture on the main thread, so it stood still whenever the page worked, and runs a transform apart from it. Never put the picture back there, and never bring the transform to Chromium.

## Reading a run's state

- Every surface re-reads after a reconnect (`DaemonClient.onReconnect`), which the client also raises after a long hidden spell or `online`. A read made once per opening (a team run's own copy of its team, its timeline, changes, skills, MCP servers and the like) goes through `components/use-retried-read.ts` (`useUnread` in an effect, `useWhenBack` beside a refresh of its own), so one lost while the daemon was away is asked again and its error goes; `chats/reads-after-return.spec.tsx` lists them, and a new one joins it.
- A re-opened thread counts an open card from the daemon's state only once this opening has read it again (`useRunState`'s `fresh`), and the window's own cards only once this opening's rows have landed (`openedRunId`). A window card at or before the read's `throughSeq` that the daemon does not list is closed; a later one is the window's to judge.
- Runs held after a crash (`useHeldRuns`) read `needs-input`, "waiting for you to continue it", never working, and their call cards read stopped (a `continues` row with `held: true`) until a later row reopens them. The list is the daemon's, read once in `App` and again on a listed run's announce and after every reconnect, since a phone keeps its connection handle through a daemon restart; every surface takes it from `HeldRunIdsContext`, the command center's cards through `markHeldRuns`. Putting the dialog away lasts for that daemon's launch on this device.
- Only a LIVE terminal item mirrors its status onto the run row; a replay takes one reading from its last item that is not after-turn bookkeeping (`replayTail`, `isAfterTurnBookkeeping`). The only card counted as bookkeeping is a relayed `thread_question`: a propose_team, run_team or browser card can start a turn. A `turn_complete` stamped `insideTurn` is not terminal.
- A replayed ending older than the run row's own `running` settles nothing (`replayedEnding`), and a stop's row that says the work `continues` never marks the run failed. A working state raised on the row alone is ended by the row too (`workingByRowRef`). A settle marked `noTerminalItem` has no row behind it, so the announce itself ends `streaming` and drains the queue. A settle after the live terminal row ends `streaming` without a second drain.
- A run settling is a moment, not a flag: `settleMomentOf` reads the last terminal item first and `updatedAt` only as a fallback. A sub-agent's own status reads no run state at all: its rows, else `daemonSubagentReadings`.
- A null activity means "working, nothing named": `STANDING_ACTIVITY`, twin of `WORKING_WORDS[0]`. `RunDto.activity` seeds the phrase on open and reconnect.
- The chat live-plane key is `CHAT_LIVE_KEY`, never the daemon's owner key `agent`. Host tool names are matched only in `chats/geniro-tool.ts`.

## Clocks

- A live clock counts from a durable row's timestamp, never from its own mount, and takes its time from `useSecondNow` / `useSecondClock`, never `Date.now()` in render nor an interval of its own. The shared second stands from a lost connection until the open thread's figures were read again (`use-offline-clock.ts`), so no clock counts time nothing confirms. A silent machine stands only the clocks of its open thread (pane, Details, dialogs), at when it was last heard (`HeldSecondContext`): everything else runs on. A spec comparing with `Date.now()` pins it with `pinWholeSecond`.
- The header says one state and no figure. On the phone's second line the state's word never gives way, down to 360 px: a settled chat's last-active time goes first, then the proven count. What the chat worked and spent is one reading, `useMetricsReading` (`chats/thread-metrics.ts`), shown in Details; its detail ticks there alone, so an open chat never redraws each second.
- While a turn runs there is one clock, the worked total, with no second elapsed readout beside it. A thread total is the sum of its turns, never `updatedAt - createdAt`; a turn uses the CLI's own figure where one exists.
- An open turn's start and holds are the daemon's (`RunStateDto.turnStartedAt`, `turnHeldMs`); `opensOffTurnStretch` is a twin of `ItemDao.openTurnStartedAt`.
- A team's clock is the union of working stretches minus `pausedSpans`, counted on from `workingSince` while the run is unsettled, all three from the daemon's totals route (`teamClockFrom`); never fold them from loaded `items`. It runs while any member's turn or any call is open, a call's wait on its own monitor or command between turns included, and stands once only what the lead left running is out, and on a card only while every open turn and call waits on it (its own card, its caller's answer, or a call it made) with nothing in the background. A settle holds the time shown (`useSettleSeenAt`) until the daemon's reading of it lands. Turns are keyed by member AND call. Stopping a call never takes time off it.
- A reasoning row's length is the daemon's `thoughtMs`, never guessed.

## The context ring

- Three sources in strict recency order (`chatContextFigures`): the live delta, `Run.contextTokens`, the last settled turn of the loaded transcript; `useContextReadings` is the last fallback. Read the live value directly, never through `agents[0]`. A member's order is `cardContextOf`; a team's composer ring is its lead's.
- The ring, an agent card and the readout's headline state one figure against the MODEL's window (`contextHeadline`), never the `maxTokens` a CLI compacts at. The agent's own `/context` count is a second, tagged figure.
- Neutral below 70%, `attention` from 70%, `destructive` from 90%, judged by the rounded percentage (user decision 2026-12-16, `contextTone`).
- A geniro-performed compaction invalidates earlier readings: the ring shows empty with `awaitingReading`.
- The context panel is fetched on open, and again every `LIVE_REREAD_MS` while it is open over a working agent; on a team run every readout carries `memberId`. The composer ring of a team with several agents shows its lead's window, with the plans and the spend of the whole chat under it (`daemon-plan-limits.md`). Category colours go by position, never by name.

## Money

- `formatUsd` (columns), `formatExactUsd` (standalone), `formatShortUsd` (phone lines), `formatUsdRate` (per million tokens), `formatUsdAxis` (chart ticks): never add another format. A figure nothing measured is a dash or omitted, never `$0.00` or `0`.
- A live running cost joins a recorded total only through `useSettlingCost` / `useSettlingLiveText`, so money is neither missing nor counted twice while it moves onto its row.
- A model's list price is drawn by `components/model-price.tsx` alone. An unpriced model draws nothing.
