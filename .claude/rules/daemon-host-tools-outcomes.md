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

These tools write or read only the run's own records and run nothing by themselves, so `record_outcome`, `goals`, `team_note`, `team_notes`, `milestone` and `flag_issue` are auto-approved in every mode, in all three approval lists: the chat's, the team's in-turn arm and its between-turn one. The one thing that acts, the command on a goal, has a permission of its own (_Checks_). The writes of one run are serialized, so caps hold; who wrote comes from the sink, never from the arguments.

## `record_outcome`

- A thread outcome is an append-only `thread_outcome` row, the newest kept in `Run.threadOutcome`. One that repeats the newest writes nothing unless the repeat is news (`repeatIsNews`). The user's later message, their answer to a question of the thread's agents (`newestAnswerAfter`), or a later turn of the thread's own flow that brought news (`newsTurnAfter`, never a quiet one) with no outcome recorded since, closes its `needs_you`; nothing does while a flag stands. A `needs_you` with `action` `merge` is also closed once every pull request the thread opened is merged (`mergedAt`, `daemon-pull-requests.md` → _Following_). So the agent records again when what was decided changes.
- A `success` is refused, whoever records it and in a chat too, while a goal with a check is not proven on the code as it is now, and from the member that writes the goals also while a goal with no check is open. Each is named with the reason; a refusal reads the code first and never answers `unchanged`. geniro closes none of them for the agent. `partial`, `failed` and `abandoned` are never held. A recorded success copies what proved it onto its row (`proofs`), so a later edit never rewrites it.
- Without one, the outcome is derived from the goals once none is open and none was left unproven at the end of the last turn (`Goal.unprovenAtTurnEnd`, cleared once it is proven again; an edit after that turn takes nothing back) (`threadOutcomeOf`, `utils/run-goals.ts`, the only builder of the served outcome).
- A pull-request call writes a `run_outcome` row; the newest per pull request is the outcome, compared with the ROWS, never the `Run.runOutcomes` column, whose write may have failed. Questions asked and the team slug are the daemon's, never the agent's. `review_rounds` is optional: a call without it keeps the number already measured for that pull request, else the row holds null, which is shown as not measured and left out of every average.

## Which message answers

- `answer` marks the message that answers the user, and the card shows exactly that one (user decision). Only the thread's own flow has one: a mark from a conversation answering a call writes nothing and answers `in-call`, not an error. The mark names a message by its place and is resolved when read (twin: `chats/answer-mark.ts`): a stopped or failed turn names none, and an earlier mark still stands.
- `ThreadAnswerService` is the ONE reading of what a thread answered, behind the board card, the Done row, the watched wake and every settle's `summary`. Never pick a thread's text anywhere else. A quiet stretch (a stage reminder, a signal after the work was declared done, bookkeeping tools) never takes the answer's place, earns no unread mark and no banner.

## `goals`

- In a team run only the LEAD writes them, in its own conversation while its turn runs or its CLI works by itself after it (user decision: a member answering a call had replaced the run's goals with its own checklist); `list` stays open to every member. A chat and the user's own edits are not held to that.
- `set` never takes away a goal the user added or reworded (`Goal.byUser`; null on a goal older than the column, whose writer is unknown, so it stays too), a protected one or one being checked; its answer names the ones kept. A draft with the words and command of an achieved goal is that goal. `source` alone keeps nothing, since an agent sends `user` too: it counts only on a goal that has, or had, a check (_Protected goals_).
- `GoalsService` is the one writer of `run_goals` and `goal_checks`.
- An agent changes open goals only, but for `complete` of an achieved goal whose proof no longer holds, which runs its check again; a removed goal is soft-deleted, so its number is never handed out again. A stage with `requireGoals` refuses `complete` while the run has none.
- It carries `ALWAYS_LOADED_TOOL_META`: deferred, its description reached a model only after it had decided to search for it.

### Checks

- A goal may carry a command (`goal_checks`, one row a goal, gone with the run). Geniro runs it itself (`GoalCheckService`), one at a time per run, never inside a goals write: when an agent completes the goal as achieved, or on the user's Run check. A goal with a check is `achieved` only when it passed or the user closed it.
- **May it run** is decided in the daemon, twice: by `GoalCommandPolicy` when an agent sets the command, by the turn's own rules for `sh.run` (user decision: at once in `auto`; one card for each exact command and folder in every other mode, Codex outside `auto`, planning and unreadable rules included; the CLI's own deny refuses), and by `GoalCheckService.launch` at every start, in this one order: read all it goes by at once (`StartBasis`: the folder, the CLI's rules and hooks, the mode), the chat's slow history caught up with before that and never inside it; judge by exactly that, hooks run; read the code they left; read `StartBasis` again, and start only when it is the same, else the check could not start and says why. Never start one any other way, never judge by another read than the compared one, and never await anything between the last read and the process.
  - The user's word (`GoalCheck.approvedBy: 'user'`: a card, Run check, a command they typed) holds for that command and folder in every mode; the turn's rules (`'rules'`) hold only while they still allow it as the check comes to its start, else it goes on the card. A CLI's deny rule or hook, an archived chat and a folder no longer the chat's refuse both. With no turn to ask, only a refusal is taken from the CLI's files (`startingHooks`).
  - An answer is for what was shown: a card approves only the commands its row was drawn with, and Run check names its command and folder (`409` when it is another now).
  - `GoalCheck.attempt` names the one run that is out: a run the goal let go of records nothing. A request made before a Stop starts nothing after it (`GoalCheckService.stopsOf`, read as the request or a card's answer is TAKEN, before any wait), and what a Stop ended wakes no agent, however it came out.
- The result speaks of the code it ran on (`CodeStamp`, by content, so a commit of the same files keeps it). The daemon runs no git: Electron main reads it (`main/code-stamp.ts`) over the window's bridge; with no window or no repository, or when it was first read after the command had begun, the code is not identified, and a passed check still counts. The reading trusts neither the index's dates nor its marks (`assume-unchanged`, `skip-worktree`): it names what is on disk. It happens in a git folder of its own, without the repository's config and the git paths of the app's environment, so no program that config names can run, also one written into it meanwhile.
- A proof is compared again at a turn's end, before a success and when the goals list is read; out of date never changes `status`. A command that passed while the files changed proves nothing (`moved`). 126, 127 and a missing folder are "could not start", never a failure; a time limit and a foreign signal are failures.
- **Never goes out of date** is the user's mark alone (their routes only; the tool's schema refuses it). An agent's change of the words, command or folder takes it off.
- A result later than the call's own wait (`GOAL_CHECK_WAIT_MS`, or what a script has left) reaches the agent as ONE host wake once the queue is empty, and its goal closes as that turn starts. Stop, archive and delete end the run's checks, wake nobody, and leave the user's own command buttons to their own rules. A check cut off by a restart reads `interrupted`, and its agent hears so at its next turn.
- Output is masked, cut to its end, read on request only, and never written into `run_goals`, `runs.goals` or `run_status`.
- A goal counts as proven when its check holds, when the user closed it, or when it has no check and is achieved (user decision). "N of M proven" shows only where some goal not dropped has a check; the board reads it from `proofCountOf`, TWIN of the renderer's `proofCount`.

### Checks the user decides

- `GoalCheck.kind` is `command` (null on a row older than the column), `picture`, `page` or `person`. For the last three no command runs and an agent's `complete` only asks (`GoalsService.show`): the user's own close proves the goal, and nothing else does (user decision «Только после моего нажатия»), a command result left beside it by an older build included (`isProven`). It is asked on the goal itself and wakes nobody once given, so an agent is told not to wait for it.
- What is shown is fixed as it is read (`GoalEvidenceService`): a picture's bytes are copied into the run's attachments, a page is pinned at its version, so the source may change or go. `shown.id` is made of that content and the words. The user's close carries the goal's text, the check's kind and that id as their screen had them (`GoalSeen`, null for nothing shown): `409` when any is another now, a check since taken off or turned into a command included.
- A picture is read from the folders the file viewer reads without a question (`LocalFileService.rootsOfRun`), links judged on their real path, and is what its bytes are, never what its name says. That is stricter than a picture in the agent's own message (`LocalImageService.read`, any folder), since here the user is asked to vouch for it. The client offers Confirm only once the whole picture is drawn, or the page is there to open.
- The code is read as the goal is shown. A later change only marks it (`proof: 'stale'`, "code changed since"): the user's word stays, the goal counts as proven, and no line says it is out of date.

### Protected goals

- `asksBeforeChange` (`utils/goal-check-rules.ts`), the one rule (user decision): a goal the user typed or reworded in the app, one whose check failed once (`checkFailedAt`, never cleared), one recorded from the user's words that has, or had, a check, or one the user decides, from the moment it is set. An agent's new words, command, folder, limit, removal or drop of it goes on a card, in `auto` too, and nothing changes until the answer; `not_achieved` and `reopen` do not ask. A card about a goal that moved on is retired, never applied.
- An unasked change of a requested goal, or of one with a check, leaves one line in the thread: a `system` row with `goalEvent` beside its whole `message`, never a new item kind, which an older build could not read.

## Team notes

- One run-wide store of append-only rows; a correction is a newer note naming the old one in `supersedes`. A `pointer` needs a `subject` in the stored form (`utils/team-note-subject.ts`) and replaces the same MEMBER's standing pointer about it; the daemon replaces nothing else (user decision). A brief is about the pull requests it names and the subjects notes were filed under; a word shaped like a ticket key is a ticket only then, so no list of standards (`SHA-256`) is kept.
- Only a note a conversation was shown counts as read, kept in memory and forgotten on a compaction, a new session id or a read that may not have reached it: it over-reports, never hides. A call's opening message carries the callee's unread notes and the sheet, which count as given only once the CLI took the message. The unread figure and the sheet never ride the system prompt.
- A pointer about a pull request that ended AFTER it was written leaves the active notes, computed on each read; an end nobody could read leaves it active. The daemon asks no host: Electron main reports the states (`PullRequestStandings`).

## `flag_issue` and automatic flags

- When to call it is said once, `FLAG_ISSUE_MOMENTS` (`utils/host-flag-issue.ts`). Where an instruction lives (`instructionSource`, `sourceRef`) is the agent's own unverified claim and never its text; a source sent without a reference is recorded `unknown`. Texts pass `redactSecrets` at the write.
- The daemon raises its own (`FlagBroker.raiseAutomatic`): a team run a stop cut off, a geniro tool that failed inside geniro, a tool refused several times running. One per cause per thread; it never throws.

## `milestone` and the timeline

- A milestone is one line, filed in the writer's call's card; one equal to the conversation's newest writes nothing. It is never a command-center feed row.
- The timeline (`ChatTimelineService.read`) reads one index walk per kind, never a `kind IN (…)`, and never `usage_activity`; a cut says so (`eventsPartialReason`). The mapping is pure (`utils/timeline-events.ts`).