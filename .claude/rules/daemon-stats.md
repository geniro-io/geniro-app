---
description: Stats — usage and activity ledgers, run-outcome upserts, the stats folds, version diffs
paths:
  - "apps/daemon/src/v1/stats/**"
  - "apps/daemon/src/v1/agents/**/usage-figures*"
  - "apps/daemon/src/v1/agents/**/tool-metric*"
  - "apps/daemon/src/v1/agents/**/tool-usage*"
  - "apps/daemon/src/v1/agents/**/chat-metrics*"
  - "apps/daemon/src/v1/agents/adapters/**/*tool-metric*"
  - "apps/daemon/src/v1/teams/**/team-version*"
  - "apps/daemon/src/v1/agents/**/run-outcome*"
---
# Stats

## Whole-history figures

- A figure that describes a run, a thread, a call conversation, an agent or a sub-agent (tool counts, spend, tokens, worked time, turns, cache expiry) is computed by the daemon over every row of the run: an aggregate over `items`, or a total written by increments. The renderer never folds it from loaded `items`; the transcript is a window, and a fold silently describes the window.
- A listing cap never bounds a figure: a route that caps a heavy listing carries the figures in a separate uncapped list (`NodeStateWire.callFigures`).
- The renderer adds only what no durable figure holds yet — the turn in flight, or rows after the daemon's read (a `…ThroughSeq` cut-off). Its own fold is a fallback only while the daemon has no figure at all.
- A context reading is a level (the newest one), not a statistic. A tool count is the agent's own calls, every one its CLI made; a nested sub-agent or call has a count of its own.
- A new statistic ships with a daemon spec that pins it over rows outside any window or cap.

## Ledgers

- `usage_events` and `usage_activity` outlive teardown and are append-only, with three exceptions in `usage_activity`: a `run_outcome` row and a run's one `thread_outcome` row move forward to a newer outcome by their source item's seq (`upsertRunOutcome`, `upsertThreadOutcome`), and a `thread` row carries its team version stamp.
- Every read by `team_slug` filters `kind = 'thread'`: `run_outcome` rows carry the slug too.
- Ledger writes are native inserts, not flushes (a flush re-stamps loaded runs' `updated_at`). Boot backfills must stay idempotent (`(runId, seq)` unique, `dedupKey`).
- `v1/stats` observes `AgentEventBus` and never drives; nothing in `v1/agents` imports it.
- Thread metrics (`ThreadMetricsLedgerService`): one `tool_call_events` row per finished tool call of an agent, never a sub-agent's, named through `toolMetricOf`; a name that is no tool's is counted by its kind and never stored. A figure no measured run could carry is null. No backfill: runs from before the ledgers are not measured.
- Lines are measured by the desktop app per folder against one `line_baselines` commit. Day lines are growth past the series peak, never a client delta. A paired device posts neither lines nor member commits; a commit counts once per member.

## Team versions

- A team run's thread row is stamped with its team and version (`teamVersionOf`) at `run_created`: members, trigger, blocks and stages in authored order (with `maxActiveTurns: null` and `mode: 'lead'` as constants, or every recorded version changes its hash), never the name, description, `lessons`, `commitAttribution` or a member's `avatar` or `commitEmail`. An empty stage list hashes as none, and a snapshot from before members hashes as it did then (`legacyGraphVersionOf`), or old runs lose their recorded version. A run with no readable team copy is stamped with its team alone; one from before `SNAPSHOT_AT_CREATION_SINCE` is `inferred` and never registered. `TeamLedgerService.sweep()` runs before listen, since the archive sweep deletes team runs too.
- The versions table shows only dates, run count, cost, its average and the diff; run status, failed nodes, turns, pull requests, lines and work time are deliberately not shown (user decision).
- What is current is always the library file's graph. A restore backs the file up first, refuses a `baseHash` the file has moved past (`TEAM_CHANGED`), writes no new version, and records the graph it replaces. What a version does not hold stays as the file has it: the name, description, `lessons` and `commitAttribution`, and each member's `avatar` and `commitEmail` (`withVersionedPartOf`).
- A team's own figures (`utils/team-stats-fold.ts`) cover every run stamped with the slug, deleted ones included. A page that shows only runs, cost and worked time reads `…/figures`, and the Results page `…/results`; the full read, the only one that opens the tool journal, is for the tools page and one member's results. Count the tool journal inside the engine (`toolCallTallies` through `readOffThread`), never row by row.
- The Improvements page (`…/improvements`, `utils/team-improvements-fold.ts`) counts from the same ledger rows as Results through the same folds, so a share stated on both is one number: pull requests sent back is the other side of `firstTimeShare`. A goal is proven only when a check or the user closed it (`closedBy`), out of finished goals that had a check. An accepted pull request's price is everything the chat of its newest acceptance cost, whatever another chat recorded of it since; a chat with no price leaves with its pull requests. What waits is the last card of the newest analysis alone: an earlier one continued since files a later card and takes nothing from it. Which came later goes by when each started, for a deleted one by its thread row, never by when it filed a card. Applied days come from `team_recommendations`, not the version log: one row per day, whose before and after are chats by their start, cut at the neighbouring days and at 30 days, whatever the period asked. Under ten of what a figure is taken over (five in a week) it is marked `few`, never hidden or rounded to a verdict.
- Over a period, money, replies, time, calls, stages, tools and commits count by when they happened; chats, their endings and their goals by when the chat started; a pull request once, by its newest outcome in any chat of the team. A period is a number of days by the daemon's own calendar, never instants a client computed: a paired phone may be in another timezone. A polled bill is dated by its day (noon), so it is asked of `usageWithin`, never of `withinPeriod`. A share of completions reopened divides one set: the period's own, whenever they were undone. `perChat` divides the whole spend of the chats started in the period by those chats, never the period's spend. A kind of row held only from later than the period says since when (`countedSince`), the tool journal the user's retention prunes among them; a previous period the team did not live through is null, never zero.

## Usage counters

- One increment-only row per subject × source × agent × origin × project; never per day and never windowed (user decision). Names and counts only: arguments and results are never read past what identifies them.
- Counting never touches the database on the call's path: `UsageCounterService` merges in memory and flushes in batches; reads flush first. Origin is one rule, live and in the recount (`utils/tool-call-origin.ts`).
- "What exists" is `UsageRegistryService`: a subject this boot did not register is retired and never listed as never called.
- The one-time backfill and the origin recount run off the ready path, each window with its cursor in one transaction, so a kill at any point neither loses nor double-counts. The analysis reconcile keeps no state and runs on every start; until it commits, live analysis starts are handed to it (`deferLiveUse`), so none is counted twice. The origin recount is the one write that lowers a counter.
- `tool_call_events` is the only ledger pruned (`ToolCallLogRetentionService`, the user's retention), never before the first settings push nor before the backfill and recount are done. Counters are never pruned.
- Turns with and without scripts (`utils/script-turns-fold.ts`): never tokens, cost or turns per tool, since the CLIs report them per turn only.

## Money

- The spend fold is `v1/agents/utils/usage-figures.ts`, shared; never copy it. No price means `costUsd: null`, never $0. Every team usage row names the CLI its turn ran on (`turnAgentKind`, a pool member's `agentKind`), and whether its own price counts is asked of that CLI through `turnKindReader`, never of the CLI the member is on now. List prices come only from `ModelPriceCatalog`; never a hand-written price table. Provider is an adapter fact (`usage.listPrice`, `modelPriceOf`).
- Every reader that counts turns asks `isSpendWithoutTurn` first (polled rows and warm-ups are money, no turn). Polled spend is read only from the ledger rows, never from `runs`. Each request Geniro makes on its own beside a thread's turns (`SideSpend`: a prompt-cache warm-up, a suggested reply, a thread's title, a question about memory, a plugin's agent step) is a `usage_events` row of its own with its `purpose`, never rewritten by the poll. One no thread asked for is filed under `NO_RUN_ID` and is in no thread's figures.
- A thread's total never falls: a live running cost comes down only onto a row. An ending no `result` line billed carries it as its own `usage`, a process that dies writes a bill-only row, and the next boot files what a killed daemon left (`InterruptedSpendService`). Such a row beside another ending is stamped `insideTurn` (`billsStopped` after a Stop, `continues` after a killed daemon), so it is never read as an ending of its own. The adapter is told each time (`noteSpendRecorded`), so the CLI's next total does not bill it again. A row is never priced again.
- `ClaudeSessionCostLedger` persists session totals and never bills less than the process itself measured. A resume's seed is read at the new process's `system/init`, never at spawn (the replaced process writes its line as it exits).