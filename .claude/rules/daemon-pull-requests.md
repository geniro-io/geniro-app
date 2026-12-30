---
description: Pull requests and task lists captured from the transcript, following the pull requests a thread opened, and named paths
paths:
  - "apps/daemon/src/v1/agents/**/pull-request-capture*"
  - "apps/daemon/src/v1/agents/**/named-paths*"
  - "apps/daemon/src/v1/agents/**/run-named-paths*"
  - "apps/daemon/src/v1/agents/**/task-list-*"
  - "apps/daemon/src/v1/tasks/**/task-merge*"
  - "apps/daemon/src/v1/agents/**/pull-request-lifecycle*"
  - "apps/daemon/src/v1/agents/**/pull-request-after-done*"
  - "apps/daemon/src/v1/agents/**/pull-request-done-marks*"
  - "apps/daemon/src/v1/agents/**/pull-request-news*"
  - "apps/daemon/src/v1/agents/**/pull-request-fix*"
  - "apps/daemon/src/v1/agents/**/pull-request-follow*"
  - "apps/daemon/src/v1/runs/entity/pull-request-follow*"
  - "apps/daemon/src/v1/pull-requests/**"
---
# Pull requests and task lists

## Which pull requests are a thread's

- They are read from its own transcript (`pull-request-capture`), never keyed by branch. One ref model for GitHub and GitLab (`utils/pull-request-ref.ts`, twin `apps/ui/src/shared/pull-request-ref.ts`).
- `Run.pullRequests` holds the ones it OPENED: only these end a card on merge, count in Stats and stand as a card's result. `Run.touchedPullRequests` holds the ones its CLI's record names, shown on chat surfaces only.
- Opened means a URL that ENDS a line of a `tool_result` whose paired call opened one in command position (`gh pr create`, `glab mr create`, or a `git push` carrying `merge_request.create`): a GitHub URL only after `gh`, a GitLab one only after `glab` or, for a push, right under its `View merge request for …` line. A URL mid-line is a quotation; GitLab's `…/merge_requests/new` hint never counts. A result that is an object with `stdout` and `stderr`, or the JSON text of one (`sh.run`), is read stream by stream.
- A CLI record counts only when the run opened that pull request or its own rows name it: in a shared checkout the record names whatever pull request the folder's branch has.
- Store identity only, never title or state. The one exception is `pull_request_follows`: which commit and checks a thread was told about and how often, never a title or a state. Merged or open state is read only for an analysis (`PullRequestLifecycleService`), in memory.

## The scan

- Incremental, one pass per run at a time; the marker advances even when nothing was captured and stops at `ItemSeqAllocator.writtenThrough`. No repeating re-scan sweep: a rule change bumps `PULL_REQUEST_SCAN_VERSION`, and the boot sweep or the run's own turn end re-reads it once, never a listing.
- Read candidates in seq windows that yield, with one `rowsByPayloadId`, never a per-result `LIKE` over the history.
- Every announced list carries each pull request's newest recorded outcome, since the renderer replaces the whole list.

## Following (`v1/pull-requests`, user decisions)

- A followed pull request is read as the account its author had when the follow was made (`pull_request_follows.account`, null for `gh`'s own active account), whatever its project chose since. When GitHub names another account that works here as the author, the follow moves to that one instead of ending.
- Reading, reviewing and merging one go as the account the projects of the threads that OPENED it use now (`Run.pullRequests`), never as that of the thread its news goes to, which can be another project's. Threads that disagree name none: it is left unread and a merge is refused. With no such thread left it is read as the account of Settings, and not merged once any account is chosen. The merge dialog's request carries the account it was read as, and a different one by then writes nothing.
- Geniro follows every pull request a thread of this profile opened, on GitHub and GitLab, and sends its thread what broke. Electron main reads the host (`GET …/follows/due`, `POST …/readings`); the daemon decides and never reaches a host.
- News is a failed check (on GitHub an optional one too, since it turns the pull request red; on GitLab only one without `allow_failure`) or a conflict, and only once every check has finished and the same answer was read twice at least 60 s apart (`readingVerdict`). Checks that have not moved for an hour no longer hold back what already failed. A branch that is only behind is never news. Review comments are never sent: only how many are open is known.
- One delivery path: news rides a turn (`PullRequestNewsService.takeForTurn`), and a wake only opens one, with `note: null`. So a message the user wrote first carries it, and several pull requests make one turn. The row's exact text and its `delivery` id are what a restarted daemon tells a told news from an owed one by.
- `threadGate` is the one answer to "may this thread be written to": never one the user stopped, one that failed, an archived one or another profile's. Only the user's press reopens a stopped or failed one; a spent usage limit is waited out.
- After three tries that did not fix it, or a turn that ended with nothing pushed, geniro raises its own flag and stops until a person acts. After seven days without the user it asks once and stops. Only a person starts the count again: `personActed`, called from every route a person's press or message comes through (`byPerson`). An agent, the autopilot and a schedule never do, and never move a switch.
- Three switches (`fixStateOf`): the pull request's, the thread's and the app's, the narrowest choice deciding, but an "on" holds only while it is newer than every "off" wider than it. A pull request opened before `followSince` stays off until a person switches it or its thread on.
- A thread whose flag or open outcome asks to `merge` has its pull requests read whatever the switches say, ended ones included, and only then; once every one it opened is read as merged, `MergeAskService` closes the request (the outcome keeps `mergedAt`, the flag is lowered). Which are merged is held in memory only, so a restart reads them again, and a request recorded after the merge closes at the next read. A thread with no pull request, or one closed without a merge, keeps its request.
- A pull request several threads opened belongs to the oldest one not archived; archiving it hands the follow over with its count.
- A merge pressed in Geniro is reported by Electron main alone (`POST …/follows/merged`, desktop only). It ends the follow, writes one row into the thread that opened the pull request, announces `run_status.pullRequestMerged` and starts no turn. The card is ended by the merge watcher, as for a merge made on the host.
- What a host says (check names, branch names) is foreign text: cleaned and capped by `pull-request-news-text.ts`, and never a comment's text or a log.

## Named paths (`RunNamedPathsService`)

- A worktree is the run's only if one of its `tool_call`s names it: the path or its run-folder-relative form (two segments or more), ending at a path boundary, a relative form also beginning at one, so it is never found inside another repository's path. Never the run's folder or one holding it.
- One substring per parent folder goes to the database, never one per candidate; later asks read only newer rows.

## Task lists

- `task_list` `mode` says snapshot or patch and is never inferred; absent means patch. The run fold is keyed by member AND `callId` and skips delegate rows.