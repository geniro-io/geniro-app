---
description: Host tools — the sink broker base, tools kept past the turn, receipts, charts, metrics, galleries, plans, notify_user, show_ui and member sinks
paths:
  - "apps/daemon/src/v1/mcp/tools/show-chart/**"
  - "apps/daemon/src/v1/mcp/tools/show-metrics/**"
  - "apps/daemon/src/v1/mcp/tools/show-comparison/**"
  - "apps/daemon/src/v1/mcp/tools/show-gallery/**"
  - "apps/daemon/src/v1/mcp/tools/show-ui/**"
  - "apps/daemon/src/v1/mcp/tools/propose-plan/**"
  - "apps/daemon/src/v1/mcp/tools/notify-user/**"
  - "apps/daemon/src/v1/agents/**/host-*"
  - "apps/daemon/src/v1/agents/**/*.broker*"
  - "apps/daemon/src/v1/agents/**/gallery-*"
  - "apps/daemon/src/v1/agents/**/remote-image*"
  - "apps/daemon/src/v1/agents/**/surface*"
  - "apps/daemon/src/v1/agents/**/a2ui/**"
  - "apps/daemon/src/v1/agents/**/write-containment*"
  - "apps/daemon/src/v1/agents/utils/local-media-roots*"
  - "apps/daemon/src/v1/runs/entity/ui-surface*"
---
# Host tools: brokers, render tools, pages

Layout and wiring of geniro's render and card tools: `mcp-tools.md`.

## Sinks

- `HostSinkBroker` alone holds the identity check of a disposer and the `deliver` that never throws. Per-sink facts go in `register`'s options and leave with the sink, never in a side set beside it.
- A chat's tools that hold nothing of the turn stay registered past it (`ChatService.keepHostTools`), because the CLI opens a stretch by itself when a background command reports.
- No team member, the lead included, gets a chart, metrics, comparison or gallery sink. The lead alone, in its own conversation during its own turn (`registerLeadCardSinks`), gets `notify_user`, the goal writer and the card tools (`read_teams`, `propose_team`, `run_team`, `save_project_instructions`, `save_plugin`, `list_schedules`, `propose_schedule`, the resource tools; user decision). Every member gets `show_artifact`, `show_ui` and the tools that write only the run's own records.
- The tool result is a receipt; the row is the only copy of the payload.
- A card is attributed to a delegate only when the turn is held, exactly one delegate is open and its launching call is known (`attributableDelegate`). Otherwise null; never guess.
- `utils/write-containment.ts` judges every write geniro lets through unasked: lexical and real path, under both readings; hard-linked targets are refused.

## Charts, metrics, comparison, gallery, plan

- The daemon never opens a local picture of a gallery: the renderer reads it through the image route's guards.

## `notify_user` and the flag

- `notify_user` is for a request only: the user must decide, check, try or do something, never because a monitor, server or command is still running. A flag is drawn as "Needs your decision" everywhere, so no informational flag may exist.
- The flag is lowered by the user's next message to the thread, by their answer to any question of its agents (user decision: whatever the question was about), by a `tell_threads` its agent has, or by the Inbox's Got it.
- geniro raises a flag of its own (`NotifyBroker.raiseByGeniro`) only when a pull request it follows needs the user.

## `show_ui` (A2UI v1.0, `utils/a2ui/`)

- Media urls of a card are literal strings, downloaded, or copied from the run's folder or the temp dirs only (`localMediaRoots`), and judged by bytes.
- An obscured TextField's value is never stored: refused as a draft, registered as a secret and masked in a press's stored row. The stored copy of a press is built from what may be shown (`shownPress`), never by looking for the value: the card's functions can trim or format it. An agent's write to a pointer the user changed wins and is listed in `overriddenDrafts` (user decision).
