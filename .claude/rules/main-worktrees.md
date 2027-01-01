---
description: Task worktrees — what may be created, committed or deleted, and the loops that start runs by themselves
paths:
  - "apps/ui/src/main/worktree-*"
  - "apps/ui/src/main/file-clone*"
  - "apps/ui/src/main/git-index-stats*"
  - "apps/ui/src/main/run-until-quit*"
  - "apps/ui/src/main/finished-*"
  - "apps/ui/src/main/task-run-start*"
  - "apps/ui/src/main/fire-start*"
  - "apps/ui/src/main/*-conductor*"
  - "apps/ui/src/main/run-folders*"
  - "apps/ui/src/main/git-info*"
---
# Task worktrees and runs main starts

## Task worktrees

The rules for `worktree-service.ts` keep user work from being deleted.

- Pass `--` before a worktree's path in a git command.
- `<userData>/worktrees.json` is the only thing that authorizes a recursive delete.
- A deleted card's worktree goes only through `pruneDeletedCardWorktree`, which asks the daemon first: the board that asks may not know an agent works in it.
- A worktree is collected only when the daemon calls its work finished: never remove every clean worktree at launch, never act off a card's column or off a run settling.
- `settleWorktreeForTask` is the only path allowed to clear a dirty tree: `git add -A` and a commit onto the task's own branch first, hooks run, never skipped. The branch is never removed. The folder goes by a `git worktree remove` that looks once more by itself, so a file written after the commit keeps it, never by a recursive delete nor with `--force`, which skips that look: what git refuses is kept, with git's own word for it.
- A registry row names whose it is: a task, a schedule fire or a chat of the user's Mac (`owner`). Each owner has its own answer to "is this finished" (`finished-oracles.ts`); without one the reaper keeps its rows.
- A worktree holding a repository of its own inside is never removed: a commit records only a link to it (`holdsAnotherRepository`). There is no exception for one that looks reproducible, a package manager's clone included: a tag may be local, a mirror may have been pushed to.
- Whatever makes, commits or removes a card's worktree runs in its turn (`inWorktreeTurn`), the daemon asked inside it: every open client asks for the same collection. Never call one such export from inside another's turn: it would wait for itself.
- `removeWorktreeOnRequest` (the user's Remove press) also removes a clean worktree on any branch, never one on a detached HEAD, half way through an operation, with an open card, or whose repository moved. A directory the registry does not name goes only through `git worktree remove` without `--force`.
- A NEW copy, a card's or a schedule run's, starts from `origin`'s default branch, fetched right before, when the folder is on a main branch with no commit of its own, else from the folder's own HEAD (user decision, `serverBaseOf`).
- A new copy is made only through `addFullCopy` (`worktree-lfs.ts`). Where the disk can clone, its LFS files are clones of the repository's own store, always and with no setting (user decision), since git would write every file out again. Every step that writes into the copy runs through `runUntilQuit`, whose process group ends with the app however the app ends: an orphan would write into the next copy.
- `countChangedFiles` is null when git could not say, never read as clean.

## Starts nobody pressed

- Autopilot and command center starts decide nothing about capacity: the daemon enforces the cap and the breaker. After a refused start give back only the worktree this start made, and only when the daemon says no other start of the card holds it (`mayGiveBack`); when it cannot say, or never answered the start, keep it.
  - The autopilot's starts always run in `auto`.
  - A command center start names no approval of its own, so the user's default applies, never `auto`.
