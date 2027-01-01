---
description: Chats page — a thread's pull requests, merging, the fix switches, outcomes and stage progress
paths:
  - "apps/ui/src/renderer/chats/use-thread-pull-requests*"
  - "apps/ui/src/renderer/chats/use-pull-request-*"
  - "apps/ui/src/renderer/chats/pull-request-*"
  - "apps/ui/src/renderer/chats/settled-pull-requests*"
  - "apps/ui/src/renderer/chats/merge-pull-request-dialog*"
  - "apps/ui/src/renderer/chats/run-outcome*"
  - "apps/ui/src/renderer/chats/use-run-outcomes*"
  - "apps/ui/src/renderer/chats/use-run-daemon-read*"
  - "apps/ui/src/renderer/chats/stage-*"
  - "apps/ui/src/renderer/chats/stages-section*"
  - "apps/ui/src/renderer/chats/chat-list-item*"
  - "apps/ui/src/renderer/chats/screen/use-thread-progress*"
  - "apps/ui/src/renderer/components/stage-graph*"
  - "apps/ui/src/shared/pull-request-*"
---
# Chats — pull requests and stage progress

## Pull requests

- A thread's pull requests are only those it opened or its CLI recorded it touching (`Run.pullRequests`), addressed by URL through `use-thread-pull-requests.ts`, the only source for the panel, the sidebar and the shelf; GitLab merge requests included (`!N`). Never a branch-scoped list. The list is replaced wholesale on each announce.
- A sidebar row names the newest resolved one it opened, and a touched one only for a thread that opened none.
- A ref whose state is not known never draws a state glyph: Reading…, Status unavailable, or Not found, each with its reason in the row itself, since a touch screen shows no tooltip. A read with no answer keeps the state an earlier read found, marked as not refreshed. Not found keeps no earlier state and is left out of timed reads.
- A ref the host could not answer still draws a row, explaining a missing CLI, login or access, with the fixing command in Terminal, never on a paired device.
- Checks are worded as CI, so they never read as the thread's own state.
- The one line under an open pull request is `pullRequestLineOf` (pure): what the host says from `PullRequestInfo.landing`, what geniro does from the daemon's follow record, and the record's words only while both name the same commit. Null draws nothing. The same block and switches stand in the inspector, the shelf list and a card's result, never in the command center's list, the review screen or the sidebar.
- The shelf chip never takes a coloured ground: a pull request with failing checks or a conflict adds one warning mark after its words, and the tooltip and accessible name say which and what (user decision). One that waits for the user turns the mark to the attention tone and is named first, with why. The manager's chip and rows read the same conflict from `PullRequestInfo.landing`.
- Settled pull requests fold behind one line (`settled-pull-requests.tsx`, the only test and wording for it): always in the shelf's list, a lone one included, shut each time it opens (user decision), and in Details once there are several.
- Merge (`use-pull-request-merge.tsx`, `merge-pull-request-dialog.tsx`) is the user's alone. Whether it is offered is `mergeOfferOf` (`shared/pull-request-offer.ts`), asked by the row and again by Electron main right before the command. The dialog reads the host afresh as it opens and sends the commit it showed; a refusal keeps it open, and Check again reads the host and asks anew. Nothing in it moves or changes its name after the first frame: an unseen copy of its loading state sets the height, longer text scrolls inside, and a fresh reading that turns a merge into one past the review, or back, only says so. The dialog is drawn by the screen, not by the list that opened it, which may close under it.
- What a press came to is one record per pull request (`pull-request-merges.ts`), shared by every list. A merge the host did not confirm is unconfirmed, and a press the Mac never answered is unanswered: neither is a refusal, and the second offers Merge again at once, since main never sends a merge twice. Every surface that reads pull requests hears of a merge through `announcePullRequestMerged`, from any device.
- The fix switches (`PullRequestFixSwitch`, `PullRequestFixHeader`, the thread menu's `fix-pull-requests`) stand outside the row's link, are the user's alone, and are shown disabled in an archived thread. Their state is the daemon's (`RunWire.pullRequestFix`, `pullRequestFollows`), replaced whole on each announce.
- The row of news sent to an agent folds to its first line and opens to the exact text the agent got (`pull-request-news-payload.ts`). The wake that only opened the turn is not drawn.
- A recorded outcome is the daemon's (`DisplayedPullRequest.outcome`, `GET /v1/chats/:runId/outcomes`), never folded from the window.
- `keepFresherRows`: what is written without moving `updatedAt` (a pin, a colour, the pull-request list, live readings) is decided by the listing, unless an announce of that very reading arrived while it was in flight. A recorded outcome is written that way too and is ordered by its `seq`.

## Stage progress

- It is the daemon's `RunDto.stages`, replaced whole by every `run_status.stages`, never folded from `stage_change` rows.
- A move carries `expectedRev`; a `409 STAGE_PROGRESS_CHANGED` keeps the dialog open and asks again.
- Every stage graph is the one `components/stage-graph.tsx` (React Flow + ELK, lazy); a spec awaits `__tests__/settle-stage-graphs.ts`.

