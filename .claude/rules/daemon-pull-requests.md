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
  - "apps/daemon/src/v1/agents/services/action-press*"
  - "apps/daemon/src/v1/agents/dao/item.dao*"
---
# Pull requests and task lists

## Which pull requests are a thread's

- Store a pull request's identity only, never its title or state.

## The scan

- After changing a capture rule bump `PULL_REQUEST_SCAN_VERSION`: the boot sweep or the run's own turn end re-reads each run once. Never add a repeating re-scan sweep, and never re-read from a listing.
- Read candidates in seq windows that yield, with one `rowsByPayloadId`, never a per-result `LIKE` over the history.

## Following (`v1/pull-requests`, user decisions)

- A followed pull request is read as the account its author had when the follow was made, whatever its project chose since.
- Reading, reviewing and merging one go as the account the projects of the threads that OPENED it use now, never as that of the thread its news goes to.
- Geniro follows every pull request a thread of this profile opened, on GitHub and GitLab, and sends its thread what its checks came to. Electron main reads the host; the daemon decides and never reaches a host.
- News is a failed check or a conflict, once every check has finished and the same answer was read twice some time apart. An optional check counts on GitHub, since it turns the pull request red; one with `allow_failure` on GitLab does not. Review comments are never sent, nor a branch that is only behind.
- Passed checks are news too (user decision): one message for a commit, `greenSha`, and never a promise that it can be merged. Where the first left skipped checks, a second and last one goes out once more checks of that commit have passed than `greenPassed`, as after a draft is marked ready (user decision). Count them, never match names: a skipped matrix job is listed with its expressions unexpanded and runs under other names. It is no try and calls nobody. None for a commit where no check passed (none listed, or all skipped, as on a draft), or with one cancelled, unread or waiting for a person's press.
- `threadGate` is the one answer to "may this thread be written to": never one the user stopped, one that failed, an archived one or another profile's. Only the user's press reopens a stopped or failed one.
- After a few tries that did not fix it, geniro raises its own flag and stops until a person acts; after days without the user it asks once and stops. Only a person starts the count again: call `personActed` from every route a person's press or message comes through (`byPerson`). An agent, the autopilot and a schedule never do, and never move a switch.
- Three switches, the pull request's, the thread's and the app's: the narrowest choice decides, but an "on" holds only while it is newer than every "off" wider than it. A pull request opened before `followSince` stays off until a person switches it or its thread on.
- A thread that asks to `merge` has its pull requests read whatever the switches say, and its request closes by itself once every one it opened is merged.
- A merge pressed in Geniro is reported by Electron main alone: it ends the follow, writes one row into the thread and starts no turn.
- What a host says (check names, branch names) is foreign text: cleaned and capped by `pull-request-news-text.ts`, and never a comment's text or a log.
