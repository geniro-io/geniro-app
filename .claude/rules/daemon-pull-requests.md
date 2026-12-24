---
description: Pull requests and task lists captured from the transcript, and named paths
paths:
  - "apps/daemon/src/v1/agents/**/pull-request-capture*"
  - "apps/daemon/src/v1/agents/**/named-paths*"
  - "apps/daemon/src/v1/agents/**/run-named-paths*"
  - "apps/daemon/src/v1/agents/**/task-list-*"
  - "apps/daemon/src/v1/tasks/**/task-merge*"
  - "apps/daemon/src/v1/agents/**/pull-request-lifecycle*"
  - "apps/daemon/src/v1/agents/**/pull-request-after-done*"
  - "apps/daemon/src/v1/agents/**/pull-request-done-marks*"
---
# Pull requests and task lists

## Which pull requests are a thread's

- They are read from its own transcript (`pull-request-capture`), never keyed by branch. One ref model for GitHub and GitLab (`utils/pull-request-ref.ts`, twin `apps/ui/src/shared/pull-request-ref.ts`).
- `Run.pullRequests` holds the ones it OPENED: only these end a card on merge, count in Stats and stand as a card's result. `Run.touchedPullRequests` holds the ones its CLI's record names, shown on chat surfaces only.
- Opened means a URL that ENDS a line of a `tool_result` whose paired call opened one in command position (`gh pr create`, `glab mr create`, or a `git push` carrying `merge_request.create`): a GitHub URL only after `gh`, a GitLab one only after `glab` or, for a push, right under its `View merge request for …` line. A URL mid-line is a quotation; GitLab's `…/merge_requests/new` hint never counts. A result that is an object with `stdout` and `stderr`, or the JSON text of one (`sh.run`), is read stream by stream.
- A CLI record counts only when the run opened that pull request or its own rows name it: in a shared checkout the record names whatever pull request the folder's branch has.
- Store identity only, never title or state. Merged or open state is read only for an analysis (`PullRequestLifecycleService`), in memory.

## The scan

- Incremental, one pass per run at a time; the marker advances even when nothing was captured and stops at `ItemSeqAllocator.writtenThrough`. No repeating re-scan sweep: a rule change bumps `PULL_REQUEST_SCAN_VERSION`, and the boot sweep or the run's own turn end re-reads it once, never a listing.
- Read candidates in seq windows that yield, with one `rowsByPayloadId`, never a per-result `LIKE` over the history.
- Every announced list carries each pull request's newest recorded outcome, since the renderer replaces the whole list.

## Named paths (`RunNamedPathsService`)

- A worktree is the run's only if one of its `tool_call`s names it: the path or its run-folder-relative form (two segments or more), ending at a path boundary, a relative form also beginning at one, so it is never found inside another repository's path. Never the run's folder or one holding it.
- One substring per parent folder goes to the database, never one per candidate; later asks read only newer rows.

## Task lists

- `task_list` `mode` says snapshot or patch and is never inferred; absent means patch. The run fold is keyed by member AND `callId` and skips delegate rows.