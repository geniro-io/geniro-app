---
description: Host tools — record_outcome (thread and pull-request outcomes), goals, the team-note store, flag_issue, milestone steps and the thread timeline
paths:
  - "apps/daemon/src/v1/agents/**/*goals*"
  - "apps/daemon/src/v1/agents/**/goal-writers.broker*"
  - "apps/daemon/src/v1/agents/**/team-note*"
  - "apps/daemon/src/v1/agents/**/chat-team-notes*"
  - "apps/daemon/src/v1/agents/**/run-outcome*"
  - "apps/daemon/src/v1/agents/**/chat-run-outcomes*"
  - "apps/daemon/src/v1/mcp/tools/record-outcome/**"
  - "apps/daemon/src/v1/mcp/tools/goals/**"
  - "apps/daemon/src/v1/mcp/tools/team-note/**"
  - "apps/daemon/src/v1/mcp/tools/team-notes/**"
  - "apps/daemon/src/v1/mcp/tools/flag-issue/**"
  - "apps/daemon/src/v1/agents/**/flag.broker*"
  - "apps/daemon/src/v1/agents/**/agent-flag*"
  - "apps/daemon/src/v1/agents/**/host-flag-issue*"
  - "apps/daemon/src/v1/mcp/tools/milestone/**"
  - "apps/daemon/src/v1/agents/**/milestone*"
  - "apps/daemon/src/v1/agents/**/chat-timeline*"
  - "apps/daemon/src/v1/agents/**/timeline-events*"
---
# Host tools — outcomes, goals, team notes, flags, milestones, timeline

These tools write or read only the run's own records and decide nothing, so `record_outcome`, `goals`, `team_note`, `team_notes`, `milestone` and `flag_issue` are auto-approved in every mode, in all three approval lists: the chat's, the team's in-turn arm and its between-turn one. The writes of one run are serialized, so caps hold; who wrote comes from the sink, never from the arguments.

## `record_outcome`

- A thread outcome is an append-only `thread_outcome` row, the newest kept in `Run.threadOutcome`. One that repeats the newest writes nothing unless the repeat is news (`repeatIsNews`). The user's later message, or a later turn of the thread's own flow that brought news (`newsTurnAfter`, never a quiet one) with no outcome recorded since, closes its `needs_you`; nothing does while a flag stands. So the agent records again when what was decided changes.
- A `success` from the member that writes the goals is refused while a goal is open, naming each; geniro closes none itself. `partial`, `failed` and `abandoned` are never held.
- Without one, the outcome is derived from the goals once none is open (`threadOutcomeOf`, `utils/run-goals.ts`, the only builder of the served outcome).
- A pull-request call writes a `run_outcome` row; the newest per pull request is the outcome, compared with the ROWS, never the `Run.runOutcomes` column, whose write may have failed. Questions asked and the team slug are the daemon's, never the agent's. `review_rounds` is optional: a call without it keeps the number already measured for that pull request, else the row holds null, which is shown as not measured and left out of every average.

## Which message answers

- `answer` marks the message that answers the user, and the card shows exactly that one (user decision). Only the thread's own flow has one: a mark from a conversation answering a call writes nothing and answers `in-call`, not an error. The mark names a message by its place and is resolved when read (twin: `chats/answer-mark.ts`): a stopped or failed turn names none, and an earlier mark still stands.
- `ThreadAnswerService` is the ONE reading of what a thread answered, behind the board card, the Done row, the watched wake and every settle's `summary`. Never pick a thread's text anywhere else. A quiet stretch (a stage reminder, a signal after the work was declared done, bookkeeping tools) never takes the answer's place, earns no unread mark and no banner.

## `goals`

- In a team run only the LEAD writes them, in its own conversation while its turn runs or its CLI works by itself after it (user decision: a member answering a call had replaced the run's goals with its own checklist); `list` stays open to every member. A chat and the user's own edits are not held to that.
- `set` never takes away a goal the user added or reworded (`Goal.byUser`, never `source`, which an agent sends as `user` too; for a goal older than that column, whose writer is unknown, `source: user` counts as theirs); its answer names the ones kept.
- An agent touches open goals only; a removed goal is soft-deleted, so its number is never handed out again. A stage with `requireGoals` refuses `complete` while the run has none.
- It carries `ALWAYS_LOADED_TOOL_META`: deferred, its description reached a model only after it had decided to search for it.

## Team notes

- One run-wide store of append-only rows; a correction is a newer note naming the old one in `supersedes`. A `pointer` needs a `subject` in the stored form (`utils/team-note-subject.ts`) and replaces the same MEMBER's standing pointer about it; the daemon replaces nothing else (user decision).
- Only a note a conversation was shown counts as read, kept in memory and forgotten on a compaction, a new session id or a read that may not have reached it: it over-reports, never hides. A call's opening message carries the callee's unread notes and the sheet, which count as given only once the CLI took the message. The unread figure and the sheet never ride the system prompt.
- A pointer about a pull request that ended AFTER it was written leaves the active notes, computed on each read; an end nobody could read leaves it active. The daemon asks no host: Electron main reports the states (`PullRequestStandings`).

## `flag_issue` and automatic flags

- When to call it is said once, `FLAG_ISSUE_MOMENTS` (`utils/host-flag-issue.ts`). Where an instruction lives (`instructionSource`, `sourceRef`) is the agent's own unverified claim and never its text; a source sent without a reference is recorded `unknown`. Texts pass `redactSecrets` at the write.
- The daemon raises its own (`FlagBroker.raiseAutomatic`): a team run a stop cut off, a geniro tool that failed inside geniro, a tool refused several times running. One per cause per thread; it never throws.

## `milestone` and the timeline

- A milestone is one line, filed in the writer's call's card; one equal to the conversation's newest writes nothing. It is never a command-center feed row.
- The timeline (`ChatTimelineService.read`) reads one index walk per kind, never a `kind IN (…)`, and never `usage_activity`; a cut says so (`eventsPartialReason`). The mapping is pure (`utils/timeline-events.ts`).