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

- The window and a paired phone name the thread and nothing else (`main/thread-changes.ts`): its folder and start come from the daemon, its worktrees from git and the transcript. A new read of a folder never takes a path from the caller where a remote device may call it, unless the thread is named with it and `holds` says the folder is that thread's, as `listCommits` does.
- Roots and figures come from `use-changes-source.ts` (`changesPlanOf`, `changesReadingOf`), the one selector the chip, the phone row and the review screen read.

## The review screen (`changes-review-dialog.tsx`)

- Nothing on the review screen may cost a storage read or a walk of the list per file.
- The review screen is read-only toward the tree: it never stages, reverts or writes to git, and nothing is ever posted to the host.
- The hash of a Viewed mark is FNV-1a, never `crypto.subtle`: the phone's page is not a secure context.
- Comments live in the daemon (`review_comments`), never in git, and are written in the diff itself, never in a popup. `REVIEW_MAX_COMMENTS` in the renderer is a twin of the daemon's: change both.
- A comment stands on the lines it was made on or is Outdated (`placeInDiff`, `review-line-place.ts`): in doubt it is Outdated, never on a copy.
