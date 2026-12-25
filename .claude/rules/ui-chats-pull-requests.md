---
description: Chats page — a thread's pull requests and their outcomes, stage progress, the sidebar row, and the changes chip and review screen
paths:
  - "apps/ui/src/renderer/chats/use-thread-pull-requests*"
  - "apps/ui/src/renderer/chats/pull-request-*"
  - "apps/ui/src/renderer/chats/run-outcome*"
  - "apps/ui/src/renderer/chats/use-run-outcomes*"
  - "apps/ui/src/renderer/chats/use-run-daemon-read*"
  - "apps/ui/src/renderer/chats/timeline-tab*"
  - "apps/ui/src/renderer/chats/stage-*"
  - "apps/ui/src/renderer/chats/stages-section*"
  - "apps/ui/src/renderer/chats/use-chat-run*"
  - "apps/ui/src/renderer/chats/chat-list-item*"
  - "apps/ui/src/renderer/chats/changes-review-dialog*"
  - "apps/ui/src/renderer/chats/review-*"
  - "apps/ui/src/renderer/chats/use-review-comments*"
  - "apps/ui/src/renderer/chats/use-chat-changes*"
  - "apps/ui/src/renderer/chats/changes-tree*"
  - "apps/ui/src/renderer/chats/use-run-work-folders*"
  - "apps/ui/src/renderer/components/stage-graph*"
---
# Chats — pull requests, stage progress and changes

## Pull requests

- A thread's pull requests are only those it opened or its CLI recorded it touching (`Run.pullRequests`), addressed by URL through `use-thread-pull-requests.ts`, the only source for the panel, the sidebar and the shelf; GitLab merge requests included (`!N`). Never a branch-scoped list. The list is replaced wholesale on each announce.
- A sidebar row names the newest resolved one it opened, and a touched one only for a thread that opened none.
- A ref whose state is not known never draws a state glyph: Reading…, Status unavailable, or Not found, each with its reason. A read with no answer keeps the state an earlier read found, marked as not refreshed. Not found keeps no earlier state and is left out of timed reads.
- A ref the host could not answer still draws a row, explaining a missing CLI, login or access, with the fixing command in Terminal, never on a paired device.
- Checks are worded as CI, so they never read as the thread's own state.
- A recorded outcome is the daemon's (`DisplayedPullRequest.outcome`, `GET /v1/chats/:runId/outcomes`), never folded from the window.
- `keepFresherRows`: what is written without moving `updatedAt` (a pin, a colour, the pull-request list, live readings) is decided by the listing, unless an announce of that very reading arrived while it was in flight. A recorded outcome is written that way too and is ordered by its `seq`.

## Stage progress

- It is the daemon's `RunDto.stages`, replaced whole by every `run_status.stages`, never folded from `stage_change` rows.
- A move carries `expectedRev`; a `409 STAGE_PROGRESS_CHANGED` keeps the dialog open and asks again.
- Every stage graph is the one `components/stage-graph.tsx` (React Flow + ELK, lazy); a spec awaits `__tests__/settle-stage-graphs.ts`.

## Changes: what is counted

- "Changed since this chat started" uses `upstreamBaseSince` and excludes what a pull brought in; the header names the ref and claims no cause. A folder on one of the thread's open pull requests is measured from that pull request's base.
- A worktree is the thread's only if main lists it as a linked worktree made after the thread started, it is neither the main checkout nor a geniro task worktree, AND the run's own tool calls name it (`use-run-work-folders.ts`).
- One read runs ONE `git diff --raw -p`, and at most `FOLDER_READS_AT_ONCE` folders are read at once in the app. A read past its cap draws `N+`.
- Roots and figures come from `use-changes-source.ts` (`changesPlanOf`, `changesReadingOf`), the one selector the chip, the phone row and the review screen read. A pull request checked out in one of the thread's folders is read from that folder; every other one from its host, only while the review screen is open.

## The review screen (`changes-review-dialog.tsx`)

- Read-only toward the tree: it never stages, reverts or writes to git, and nothing is ever posted to the host.
- Code, revealed lines and quotes show every invisible or bidi character as a `<U+XXXX>` mark, so the reviewer reads what the file holds; anchoring compares without them (`withoutHiddenText`, twin of the daemon's `hidden-text.ts`).
- "Show N more lines" reads the worktree file: desktop only.
- Viewed is per device, keyed by folder, path and a hash of the body. The hash is FNV-1a, never `crypto.subtle`: the phone's page is not a secure context.
- Comments live in the daemon (`review_comments`), never in git, and are written in the diff itself, never in a popup. Drafts reach the agent only through Send review, as ONE message carrying `payload.review`; it is never delivered mid-turn, and a `RUN_BUSY` retries under the same `clientMessageId`. Opened from the command center manager's pull-request list, comments and Send review belong to the thread that opened the pull request (`PullRequestGroup.id`, the team route for a team run), never to the manager.
- A comment keeps the pull request it was made on (`pullRequest`) and is shown under that one, whichever folder or host its files are read from; one without it, made before the pull request was known, is shown by its folder.
- A comment keeps the hashes of up to 3 lines on each side of its quote and of the diff it was picked in (`context`). While that diff holds it stays at its numbers. Once it changes, a place the neighbours single out counts only where the base file's numbering confirms it (`context.pins`: the base blob and the nearest unchanged base lines over and under the quote), so a lone copy of the lines is never taken for them; lines the base has are followed even where no hunk shows them; anything else is Outdated. Without usable pins (a host's diff names no blob, a truncated diff, another base) only the stored line can be confirmed. A comment and an open field ask the same `placeInDiff` (`review-outdated.ts`), and the revealed lines never move either. One without `context` (older) takes the line nearest its old number that reads as quoted (`anchorComment`), and is Outdated only when the file on disk, or the diff itself, shows other text at its lines. Without the file (a paired device may not read it) a line the hunks cannot tell is `unchecked`: never Outdated, to the user or the agent. The card and the send ask the same question (`review-outdated.ts`). A comment whose list of files was not read whole (host failure, cut list) is neither gone nor outdated.
- A folder's commits count from its own base commit; a host pull request's come from its host, asked only when the fold opens. A commit is matched to a member through `run-commit-members.ts`, the same way as `stats/use-member-commits.ts`.
