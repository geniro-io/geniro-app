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
  - "apps/ui/src/renderer/chats/block-shell*"
  - "apps/ui/src/renderer/chats/thread-state*"
  - "apps/ui/src/renderer/components/use-retried-read*"
  - "apps/ui/src/renderer/components/use-second-tick*"
  - "apps/ui/src/renderer/chats/thread-metrics*"
  - "apps/ui/src/renderer/chats/use-settling-cost*"
  - "apps/ui/src/renderer/daemon-client*"
---
# Chats — run status, clocks and the context ring

## One vocabulary

- `RunStatusKind` / `RUN_STATUS_META` (`chats/run-status.tsx`) are the one status vocabulary. A thread's status in words is `threadStatusPhrase` (`threadRowPhrase` on a chat-list row, `threadStatusShortPhrase` in the phone's header). Never spell a thread status anywhere else; only what the board alone knows (Awaiting reply, Waiting on you) is a card's own word. `BlockStatus` is never printed verbatim (`RUN_STATUS_OF`).
- Where a thread stands (band, tone, word, whether it counts as Working) is `threadStateOf` (`chats/thread-state.ts`) on every surface. Working counts a thread that works or waits on a command, a monitor, a script call or its own sub-agent (user decision).
- A surface with a run row and no live plane reads it through `runRowStatus`.
- A finished, unheld turn waits on nothing it merely left running: its words are `3 commands running`, and a monitor, a sub-agent or a held turn outranks them with `Waiting on …` / `On a monitor` (user decision).
- `held` and `needs-input` are derived in the renderer, never stored; there is no `idle`.
- What the run waits on after its turn (`subagentsOut`, `shellsRunning`, `scriptWaits`, `monitorsStopped`, `callsWaiting`) is the daemon's word, and is never passed to the notification readings.
- On iOS alone the spinner's arc turns by a CSS transform: WebKit advances an animated picture on the main thread, so it stands still whenever the page works, and runs a transform apart from it. Never put the picture back there, and never bring the transform to Chromium.

## Reading a run's state

- Every surface re-reads after a reconnect (`DaemonClient.onReconnect`). A read made once per opening goes through `components/use-retried-read.ts`, so one lost while the daemon was away is asked again. `chats/reads-after-return.spec.tsx` lists them, and a new one joins it.
- `STANDING_ACTIVITY` (`chats/run-status.tsx`) is a twin of `WORKING_WORDS[0]` (`chats/live-words.ts`): change both.
- Host tool names are matched only in `chats/geniro-tool.ts`.

## Clocks

- A live clock counts from a durable row's timestamp, never from its own mount, and takes its time from `useSecondNow` / `useSecondClock`, never `Date.now()` in render nor an interval of its own. A silent machine stands only the clocks of its open thread (pane, Details, dialogs), at when it was last heard (`HeldSecondContext`): everything else runs on. A spec comparing with `Date.now()` pins it with `pinWholeSecond`.
- What the chat worked and spent is one reading, `useMetricsReading` (`chats/thread-metrics.ts`), shown in Details, whose detail ticks there alone, so an open chat never redraws each second.
- A thread total is the sum of its turns, never `updatedAt - createdAt`.
- `opensOffTurnStretch` (`chats/turn-duration.ts`) is a twin of `ItemDao.openTurnStartedAt`: change both.

## The context ring

- The tone of the context ring is `contextTone`, judged by the rounded percentage (user decision).
- The categories of the context panel are coloured by position, never by name.

## Money

- `formatUsd` (columns), `formatExactUsd` (standalone), `formatUsdRate` (per million tokens), `formatUsdAxis` (chart ticks): never add another format. A figure nothing measured is a dash or omitted, never `$0.00` or `0`.
- A live running cost joins a recorded total only through `useSettlingCost` / `useSettlingLiveText`, or money is missing or counted twice while it moves onto its row.
- A model's list price is drawn by `components/model-price.tsx` alone.
