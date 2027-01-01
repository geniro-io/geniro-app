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
  - "apps/ui/src/renderer/chats/answer-mark*"
  - "apps/ui/src/renderer/chats/goal-state*"
  - "apps/daemon/src/v1/agents/**/thread-answer*"
  - "apps/daemon/src/v1/mcp/code-mode/goal-command-policy*"
  - "apps/daemon/src/v1/agents/**/goal-check*"
---
# Host tools — outcomes, goals, team notes, flags, milestones, timeline

These tools write or read only the run's own records, so they are auto-approved in every mode, in all three approval lists: the chat's, the team's in-turn arm and its between-turn one. Who wrote comes from the sink, never from the arguments.

## Which message answers

- `answer` marks the message that answers the user, and the card shows exactly that one (user decision). The mark names a message by its place and is resolved when read, by this code and its twin `chats/answer-mark.ts`.
- `ThreadAnswerService` is the ONE reading of what a thread answered. Never pick a thread's text anywhere else.

## `goals`

- In a team run only the LEAD writes goals, in its own conversation (user decision: a member answering a call had replaced the run's goals with its own checklist).
- `GoalsService` is the one writer of `run_goals` and `goal_checks`.
- `goals` carries `ALWAYS_LOADED_TOOL_META`: deferred, its description reached a model only after it had decided to search for it.

### Checks

- **May a goal's command run** is decided in the daemon, twice: by `GoalCommandPolicy` when an agent sets it, by the turn's own rules for `sh.run` (user decision: at once in `auto`; one card for each exact command and folder in every other mode, Codex outside `auto`, planning and unreadable rules included; the CLI's own deny refuses), and by `GoalCheckService.launch` at every start: read `StartBasis` (the folder, the CLI's rules and hooks, the mode), judge by exactly that, read the code, read `StartBasis` again, and start only when it is the same. Never start one any other way, never judge by another read than the compared one, and never await anything between the last read and the process.
- A check's output is masked, read on request only, and never written into `run_goals`, `runs.goals` or `run_status`.
- A goal counts as proven when its check holds, when the user closed it, or when it has no check and is achieved (user decision). `proofCountOf` is the twin of the renderer's `proofCount`.

### Checks the user decides

- For a goal checked by a `picture`, a `page` or a `person` the user's own close proves it, and nothing else does (user decision «Только после моего нажатия»).

### Protected goals

- `asksBeforeChange` (`utils/goal-check-rules.ts`) is the one rule (user decision) for which goals an agent changes only through a card, in `auto` too: a goal the user typed or reworded in the app, one whose check failed once, one recorded from the user's words that has, or had, a check, or one the user decides.
- A line about an unasked goal change is a `system` row with `goalEvent`, never a new item kind, which an older build could not read.

## Team notes

- A `pointer` replaces the same MEMBER's standing pointer about its subject; the daemon replaces nothing else (user decision).
- A word shaped like a ticket key is a ticket only when a note was filed under it, so no list of standards (`SHA-256`) is kept.
- The unread figure and the sheet of pointers never ride the system prompt.

## `flag_issue` and automatic flags

- When to call `flag_issue` is said once, `FLAG_ISSUE_MOMENTS` (`utils/host-flag-issue.ts`).

## `milestone` and the timeline

- A milestone is never a command-center feed row.
- The timeline (`ChatTimelineService.read`) reads one index walk per kind, never a `kind IN (…)`, and never `usage_activity`.
