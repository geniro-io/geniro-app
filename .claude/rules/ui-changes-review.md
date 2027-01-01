---
description: The Changes review — what is counted as a thread's changes, whose folders are read, the review screen and its comments
paths:
  - "apps/ui/src/renderer/chats/changes-*"
  - "apps/ui/src/renderer/chats/review-*"
  - "apps/ui/src/renderer/chats/use-review-comments*"
  - "apps/ui/src/renderer/chats/use-chat-changes*"
  - "apps/ui/src/renderer/chats/use-changes-*"
  - "apps/ui/src/renderer/chats/use-run-work-folders*"
  - "apps/ui/src/renderer/chats/diff-*"
  - "apps/ui/src/renderer/chats/screen/use-thread-changes*"
  - "apps/ui/src/main/thread-changes*"
  - "apps/ui/src/main/git-changes*"
  - "apps/ui/src/main/git-patch*"
  - "apps/daemon/src/v1/agents/**/review-comment*"
---
# Changes and the review screen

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
