---
description: Chats page — a thread's pull requests and their outcomes, stage progress, the sidebar row, and the changes chip and review screen
paths:
  - "apps/ui/src/renderer/chats/use-thread-pull-requests*"
  - "apps/ui/src/renderer/chats/pull-request-*"
  - "apps/ui/src/renderer/chats/run-outcome*"
  - "apps/ui/src/renderer/chats/use-run-outcomes*"
  - "apps/ui/src/renderer/chats/use-run-daemon-read*"
  - "apps/ui/src/renderer/chats/goals-history*"
  - "apps/ui/src/renderer/chats/stage-*"
  - "apps/ui/src/renderer/chats/stages-section*"
  - "apps/ui/src/renderer/chats/use-chat-run*"
  - "apps/ui/src/renderer/chats/chat-list-item*"
  - "apps/ui/src/renderer/chats/changes-review-dialog*"
  - "apps/ui/src/renderer/chats/review-*"
  - "apps/ui/src/renderer/chats/use-review-comments*"
  - "apps/ui/src/renderer/chats/use-chat-changes*"
  - "apps/ui/src/renderer/chats/use-changes-*"
  - "apps/ui/src/renderer/chats/changes-tree*"
  - "apps/ui/src/renderer/chats/use-run-work-folders*"
  - "apps/ui/src/renderer/components/stage-graph*"
  - "apps/ui/src/renderer/chats/screen/use-thread-changes*"
  - "apps/ui/src/main/thread-changes*"
  - "apps/ui/src/main/git-changes*"
  - "apps/ui/src/renderer/chats/screen/use-thread-progress*"
---
# Chats — pull requests, stage progress and changes

## Pull requests

- A thread's pull requests are only those it opened or its CLI recorded it touching (`Run.pullRequests`), addressed by URL through `use-thread-pull-requests.ts`, the only source for the panel, the sidebar and the shelf; GitLab merge requests included (`!N`). Never a branch-scoped list. The list is replaced wholesale on each announce.
- A sidebar row names the newest resolved one it opened, and a touched one only for a thread that opened none.
- A ref whose state is not known never draws a state glyph: Reading…, Status unavailable, or Not found, each with its reason in the row itself, since a touch screen shows no tooltip. A read with no answer keeps the state an earlier read found, marked as not refreshed. Not found keeps no earlier state and is left out of timed reads.
- A ref the host could not answer still draws a row, explaining a missing CLI, login or access, with the fixing command in Terminal, never on a paired device; the page of a server has no terminal and shows the command as text to copy.
- Checks are worded as CI, so they never read as the thread's own state.
- The one line under an open pull request is `pullRequestLineOf` (pure): what the host says from `PullRequestInfo.landing`, what geniro does from the daemon's follow record, and the record's words only while both name the same commit. Null draws nothing. The same block and switches stand in the inspector, the shelf list and a card's result, never in the command center's list, the review screen or the sidebar.
- The shelf chip never takes a coloured ground: a pull request with failing checks or a conflict adds one warning mark after its words, and the tooltip and accessible name say which and what (user decision 2026-12-30). One that waits for the user turns the mark to the attention tone and is named first, with why. The manager's chip and rows read the same conflict from `PullRequestInfo.landing`.
- Settled pull requests fold behind one line (`settled-pull-requests.tsx`, the only test and wording for it): always in the shelf's list, a lone one included, shut each time it opens (user decision 2026-12-30), and past five in Details.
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

## Changes: what is counted

- "Changed since this chat started" uses `upstreamBaseSince` and excludes what a pull brought in; the header names the ref and claims no cause. A folder on one of the thread's open pull requests is measured from that pull request's base.
- A worktree is the thread's only if main lists it as a linked worktree made after the thread started, it is neither the main checkout nor a geniro task worktree, AND the run's own tool calls name it.
- The window and a paired phone name the thread and nothing else (`main/thread-changes.ts`): its folder and start come from the daemon, its worktrees from git and the transcript. A text is given only for a folder, file and hash one of that thread's last lists held, from that list's base, and only while the thread still exists and holds the folder and the file is still that one and not ignored, checked before a new file is opened. A new read of a folder never takes a path from the caller where a remote device may call it, unless the thread is named with it and `holds` says the folder is that thread's, as `listCommits` does.
- A commit is counted in one of the thread's folders. A folder that is not the one a pull request is read from is measured from the newest commit it shares with the default branch, the thread's pull requests (merged ones too) and the folders before it (`sharedBaseSince`), so a copy adds only its own work; a pull request that is over holds only the head its host names, so what was pushed after it still counts, and while that head is not on this Mac the folder names it in `mayRepeat` and the count reads as approximate, never as a floor; an identical uncommitted change is dropped by `changesPlanOf`.
- One read runs ONE `git diff --raw -p`, taken in as it arrives and kept as figures and a hash (`git-patch.ts`), and at most `FOLDER_READS_AT_ONCE` folders are read at once in the app. The list never carries text: `getChangeTexts` reads the files being drawn, one answer bounded in bytes and time, and says of each file it leaves out whether it changed, failed or comes later. A list past its cap still counts every file (`GitChanges.rest`); line totals are null while any file's are unmeasured.
- The figures change only when a whole reading lands (`use-changes-reading.ts`): the folders are read against the pull requests as they stood, so while either is behind or a folder gave no answer (`failed`; one git command of a read cut off is enough, see `answered` in `git-changes.ts`), the last whole plan stands entire and says it is not the newest. The reading is null until there is one, and the screen then shows no figure of its own.
- Roots and figures come from `use-changes-source.ts` (`changesPlanOf`, `changesReadingOf`), the one selector the chip, the phone row and the review screen read; the screen's header shows the chip's own reading. A merged pull request is in `plan.merged`, never counted, and shown only on the press at the foot of the list or for a comment on it; one closed without merging stays in `plan.roots` and in the count (the panel's own fold, `isSettledPullRequest`, covers both). A pull request checked out in one of the thread's folders is read from that folder; every other one from its host, only while the review screen is open.

## The review screen (`changes-review-dialog.tsx`)

- It draws what is near the view: a card and a tree row keep their room (`components/when-near.tsx`) until the scroll brings them close, and only an open card asks for its text (`review-change-texts.ts`). Nothing there may cost a storage read or a walk of the list per file.
- Read-only toward the tree: it never stages, reverts or writes to git, and nothing is ever posted to the host.
- Code, revealed lines and quotes show every invisible or bidi character as a `<U+XXXX>` mark, so the reviewer reads what the file holds; anchoring compares without them (`withoutHiddenText`, twin of the daemon's `hidden-text.ts`).
- "Show N more lines" reads the worktree file: desktop only.
- A text is kept with the hash it is of. While the one on screen is of an earlier version it is named so, with Retry, and takes no line comment and no Viewed mark; Send review asks before sending a comment it could not check.
- Viewed is per device, one short record per file in a store of its own (`review-viewed.ts`), and the review's folds are apart from the thread's (`reviewFoldsOf`), so neither pushes the other out. The hash is FNV-1a, never `crypto.subtle`: the phone's page is not a secure context.
- Comments live in the daemon (`review_comments`), never in git, and are written in the diff itself, never in a popup. Drafts reach the agent only through Send review, as ONE message carrying `payload.review`, the oldest 50 (`REVIEW_MAX_COMMENTS`, a twin in the renderer) and the rest with the next one; it is never delivered mid-turn, and a `RUN_BUSY` retries under the same `clientMessageId`. Opened from the command center manager's pull-request list, comments and Send review belong to the thread that opened the pull request (`PullRequestGroup.id`, the team route for a team run), never to the manager.
- A comment keeps the pull request it was made on (`pullRequest`) and is shown under that one, whichever folder or host its files are read from; one without it, made before the pull request was known, is shown by its folder.
- A comment stands on the lines it was made on or is Outdated (`placeInDiff`, `review-line-place.ts`): in doubt it is Outdated, never on a copy. It keeps what stood around its quote (`context`), lines opened around a hunk included, and how many added lines looked like it (`copies`, null where one could not be told from it even then, so after any change it is Outdated). While the diff it was made in holds, so do its numbers. After that a line the base has is where git still has that base line, an added line is the one place between the same base lines with a kept neighbour, and where the base moved it is the one place with the kept neighbours on both sides. Git may take a copy for the old line and the line itself for a new one, so none of them is believed (`mayBeACopy`) once more or fewer added lines read as the quote or have its neighbours, more or fewer removed lines read as it, or another place reads the same with a kept neighbour. A comment without `context` (from a version that kept none) stands at its own number only while its file was not written since (`GitChange.touchedAt`), which nothing tells of a file its host sent; a field of such a version stands while the diff is the one it was opened in. While it is on its line the screen fills its `context` in (`keepContexts`, an empty one only, never another field of the row).
- The card, a field being written, the list under Send review and the message name one place: `placeNow` finds it, `commentAt` puts its numbers on the comment, and the send names the drafts that moved (`moved`). Without the file (a paired device may not read it) a line in no hunk is `unchecked`: never Outdated, to the user or the agent. A comment whose list of files was not read whole (host failure, cut list) is neither gone nor outdated.
- A folder's commits count from its own base commit; a host pull request's come from its host, asked only when the fold opens. A commit is matched to a member through `run-commit-members.ts`, the same way as `stats/use-member-commits.ts`.
