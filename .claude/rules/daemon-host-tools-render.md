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
---
# Host tools: brokers, render tools, pages

geniro's render and card tools. Layout and wiring: `mcp-tools.md`. Brokers live in `v1/agents/services/` over `HostSinkBroker`.

## Sinks

- `HostSinkBroker`: the disposer is identity-checked (per entry) and `deliver` never throws. Keep both in the base only. Per-sink facts go in `register`'s options and leave with the sink; never keep a side set beside it.
- A chat's tools that hold nothing of the turn stay registered past it (`ChatService.keepHostTools`), because the CLI opens a stretch by itself when a background command reports; a team's stay between passes. A card that parks on the user (`propose_plan`, `propose_team`, `save_project_instructions`) dies with its turn, and a script that calls it in such a stretch is told why and what to do (`CodeModeSink.betweenTurns`); `ask_user_question` stays, as a standing card (`daemon-question-cards.md` → _Deferred questions_). The monitor tools stay only where the call is put to the user first.
- No team member, the lead included, gets a chart, metrics, comparison or gallery sink. The lead alone, in its own conversation during its own turn (`registerLeadCardSinks`), gets `notify_user`, the goal writer and the card tools (`read_teams`, `propose_team`, `run_team`, `save_project_instructions`, `save_plugin`, `list_schedules`, `propose_schedule`, the resource tools; user decision). Every member gets `show_artifact`, `show_ui` and the tools that write only the run's own records.
- The tool result is a receipt; the row is the only copy of the payload.
- A card is attributed to a delegate only when the turn is held, exactly one delegate is open and its launching call is known (`attributableDelegate`). Otherwise null; never guess.
- A transcript row naming a tool geniro no longer serves renders as an ordinary row.
- `utils/write-containment.ts` judges every write geniro lets through unasked: lexical and real path, under both readings; hard-linked targets are refused.

## Charts, metrics, comparison, gallery, plan

- Positional payloads (chart series vs `labels`, comparison cells vs `options`): blank an unreadable entry, never drop it, and re-align on both sides (renderer twin). A gallery is a set; drop unreadable entries.
- `show_metrics` figures are preformatted strings (never coerce); sentiment is stated. `show_comparison`'s recommendation is matched to an option by name.
- `show_gallery` carries paths only; the daemon never opens a local one, and the renderer reads them through the image route's guards. An http(s) entry is downloaded by the daemon (`network-constraints.md`, item 7), asked first outside `auto`; a failed one drops that tile.
- `propose_plan`: no `stale` outcome; a blank note is absent; caps truncate; use either plan mode or this tool, never both.

## `notify_user` and the flag

- For a request only: the user must decide, check, try or do something, never because a monitor, server or command is still running. A flag is drawn as "Needs your decision" everywhere, so no informational flag may exist.
- It writes one `user_flag` row and the run's standing flag (`Run.userFlag`), announced on `run_status`. It may name what it asks (`action`: `check` or `merge`); a `merge` one is also lowered once every pull request the thread opened is merged (`daemon-pull-requests.md` → _Following_). The user's next message to the thread, their answer to any question of its agents (user decision: whatever the question was about; `newestAnswerAfter`), the `tell_threads` of the manager or of the thread's project chat once the agent has it (read off the thread's own `threadMessages` row, so however long it waited), or the Inbox's Got it lowers it. A flag raised after that answer, or after the manager's message was sent, stands; a skipped question, a verdict on a command or a plan and a turn a monitor opens lower none. It never moves the thread's column.
- geniro raises one of its own (`NotifyBroker.raiseByGeniro`) only when a pull request it follows needs the user (`daemon-pull-requests.md` → _Following_). It names no member, never replaces a flag that stands, and is lowered by the same ways or once its reason is gone; one the user dismissed is not raised again for the same commit and problem.

## `show_ui` (A2UI v1.0, `utils/a2ui/`)

- One call carries the messages for ONE surface, validated whole before anything is stored; a refusal names a JSON pointer and a reason, never a stack. The card is the `ui_surfaces` row, redrawn in place, and belongs to the member that drew it.
- Media urls are literal strings, downloaded, or copied from the run's folder or the temp dirs only (`localMediaRoots`), and judged by bytes; the stored card names `geniro-media:<file>`. A Button `functionCall` other than `openUrl` is refused.
- An obscured TextField's value is never stored: refused as a draft, registered as a secret and masked in a press's stored row. A press also names the pointers typed while hidden (`hidden`), since the agent may have opened the field by the time a waiting press goes out. The thread's copy of a press on such a card is built from what may be shown (`shownPress`: words the button fixes, data bound to an open field's own value), never by looking for the value: the card's functions can trim or format it. An agent's write to a pointer the user changed wins and is listed in `overriddenDrafts` (user decision).
- A press sends the event as a user message: its words, the data-not-instructions line and a random-tag fence. A `geniroOneShot` button presses once. A member's card is pressed into its call while it runs, else to the lead.
