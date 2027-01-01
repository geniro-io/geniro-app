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
  - "apps/daemon/src/v1/agents/utils/turn-kinds*"
  - "apps/daemon/src/v1/agents/services/model-price*"
---
# Stats

## Whole-history figures

- A figure that describes a run, a thread, a call conversation, an agent or a sub-agent (tool counts, spend, tokens, worked time, turns, cache expiry) is computed by the daemon over every row of the run: an aggregate over `items`, or a total written by increments. The renderer never folds such a figure from loaded `items`: the transcript is a window, and a fold silently describes the window.
- A listing cap never bounds a figure: a route that caps a heavy listing carries the figures in a separate uncapped list.
- The renderer adds only what no durable figure holds yet — the turn in flight, or rows after the daemon's read (a `…ThroughSeq` cut-off). Its own fold is a fallback only while the daemon has no figure at all.
- A new statistic ships with a daemon spec that pins it over rows outside any window or cap.

## Ledgers

- `usage_events` and `usage_activity` outlive a run's teardown and are append-only, but for a run's polled rows, the `run_outcome` and `thread_outcome` rows, which move forward to a newer outcome, and the team version stamp of a `thread` row.
- Every read by `team_slug` filters `kind = 'thread'`: `run_outcome` rows carry the slug too.
- Ledger writes are native inserts, not flushes (a flush re-stamps loaded runs' `updated_at`). Boot backfills must stay idempotent (`(runId, seq)` unique, `dedupKey`).
- `v1/stats` observes `AgentEventBus` and never drives; nothing in `v1/agents` imports its services.
- Thread metrics have no backfill: runs from before the ledgers are not measured.
- A paired device posts neither lines nor member commits.

## Team versions

- What a team version hashes, and its constants `maxActiveTurns: null` and `mode: 'lead'`, never change shape, or every recorded version changes its hash. `TeamLedgerService.sweep()` runs before listen, since the archive sweep deletes team runs too.
- The versions table shows no run status, failed nodes, turns, pull requests, lines or work time (user decision).
- Count the tool journal inside the engine (`toolCallTallies` through `readOffThread`), never row by row.
- A period is a number of days by the daemon's own calendar, never instants a client computed: a paired phone may be in another timezone. `perChat` divides the whole spend of the chats started in the period by those chats, never the period's spend.

## Usage counters

- One increment-only row per subject × source × agent × origin × project, never per day and never windowed (user decision). Names and counts only: arguments and results are never read past what identifies them.
- `tool_call_events` is the only ledger pruned (`ToolCallLogRetentionService`, the user's retention). Counters are never pruned.
- Never state tokens, cost or turns per tool: the CLIs report them per turn only.

## Money

- The spend fold is `v1/agents/utils/usage-figures.ts`, shared: never copy it. Whether a usage row's own price counts is asked of the CLI its turn ran on, through `turnKindReader`, never of the CLI the member is on now. List prices come only from `ModelPriceCatalog`; never a hand-written price table.
- Every reader that counts turns asks `isSpendWithoutTurn` first (polled rows and warm-ups are money, no turn). Polled spend is read only from the ledger rows, never from `runs`. Each request Geniro makes on its own beside a thread's turns (`SideSpend`) is a `usage_events` row of its own with its `purpose`.
- A row is never priced again.
