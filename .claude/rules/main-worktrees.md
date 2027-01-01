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
---
# Task worktrees and runs main starts

## Task worktrees

`worktree-service.ts`. These rules keep user work from being deleted.

- A worktree lives at `<userData>/worktrees/<taskId>` on branch `geniro/task-<id>`, derived from the id and never from a title. Pass `--` before the path.
- `<userData>/worktrees.json` is the only thing that authorizes a recursive delete. A row naming a path outside the worktrees directory (compared segment-wise) is dropped and nothing is removed for it. A folder in no repository gets no worktree and no row.
- Before removing one, confirm it against `git worktree list`; leave a row you cannot confirm alone.
- A deleted card's worktree goes only through `pruneDeletedCardWorktree`, which asks the daemon first: the board that asks may not know an agent works in it.
- `reapFinishedWorktrees` removes only worktrees whose work the daemon calls finished, asked again right before the removal. Never remove every clean worktree at launch, never act off a card's column or off a run settling.
- `settleWorktreeForTask` is the only path allowed to clear a dirty tree: `git add -A` and a commit onto the task's own branch first, hooks run, never skipped; if the commit fails, keep the worktree. A kept worktree's reason goes out in `kept` and the board shows it. The branch is never removed. Only while HEAD is the task's branch with no operation half done; a detached HEAD is kept.
- A worktree holding a repository of its own inside (a checked-out submodule, or one an agent cloned or started there, bare or in a gitignored folder too) is never removed: a commit records only a link to it (`holdsAnotherRepository`). Look for it on disk: git does not show one started in a folder it already tracks. Every one counts, a package manager's clone included, with no exception for one that looks reproducible: a tag may be local, `origin/x` may name a branch the remote deleted, a mirror may have been pushed to. The person removes such a folder.
- Whatever makes, commits or removes a card's worktree runs in its turn (`inWorktreeTurn`), the daemon asked inside it: every open client asks for the same collection. Never call one such export from inside another's turn: it would wait for itself.
- `removeWorktreeOnRequest` (the user's Remove press) also removes a clean worktree on any branch, never one on a detached HEAD, half way through an operation, with an open card, or whose repository moved. A directory the registry does not name goes only through `git worktree remove` without `--force`.
- `prepareWorktree` reuses the task's standing worktree, on whatever branch its agent moved it to when the registry names it; the row keeps the task's own branch. If the start is then refused, a reused one is left alone. Anything else not empty in the slot is refused. A removed worktree is never re-created.
- A NEW copy, a card's or a schedule run's, starts where `serverBaseOf` (`worktree-base.ts`) says (user decision): from `origin`'s default branch, fetched right before, when the folder is on that branch or on `main`, `master` or `develop` and holds no commit of its own; from the folder's own HEAD on any other branch, detached, with a commit not pushed or one the default branch lacks, and without an `origin`. A server that fails or is silent never fails a start: the copy starts from `origin/<branch>` as last fetched, and the log says why. The fetch leaves the folder's branch, files and `FETCH_HEAD` alone. Pass the base as a commit, never as `origin/<branch>`, which would become the new branch's upstream.
- A new copy is made only through `addFullCopy` (`worktree-lfs.ts`). Where the disk can clone, its LFS files are clones of the repository's own store, always and with no setting (user decision): the checkout leaves pointers, `/bin/cp -c` puts the content in place, and `git-index-stats.ts` records it in the index, since git would read every file through git-lfs, which writes it out again. Whatever did not become an unchanged clone git checks out itself, so a missing object is downloaded or fails the start. The copy stays locked under a reason of its own until it is whole; one found so locked was cut short and is made again. Its folder is removed before git's record of it, or the lock is lost and the leftover refuses every later start. Every step that writes into it runs through `runUntilQuit`, whose process group ends with the app however the app ends: an orphan would write into the next copy. Where `lfs.fetchinclude` or `lfs.fetchexclude` is set, git checks out every LFS file itself.
- `.worktreeinclude` files are copied only when untracked AND gitignored, never through a symlink nor over a file already there.
- A registry row is a task's or a fire's, a schedule's or a message's (`owner: 'schedule-fire'`; a message's fire id starts `msg-`): a function keyed by one never touches the other, and the reaper keeps fire rows without a fire oracle.
- The renderer never sends a folder: `startTaskRun` takes the card, and main reads from the daemon where it works (`GET /v1/tasks/:id/workplace`).
- A card that works in its folder's checkout gets no worktree and no registry row, so nothing here ever removes or commits in that folder. Main only counts its changed files (`countChangedFiles`, null when git could not say, never read as clean) and sends the answer with the start.

## Starts nobody pressed

- **Autopilot** and **command center starts** decide nothing about capacity: the daemon enforces the cap and the breaker. A start posts the branch, never a folder; an attached card (`runAttached`) and one that works in the checkout (`checkout`) have neither: `daemon-projects-tasks.md` → _A card's run_. A refusal is ordinary: give back only the worktree this start made, and only when the daemon says no other start of the card holds it (`mayGiveBack`); when it cannot say, or never answered the start, keep it. A 409, a 5xx or a dropped connection is left for the next tick, unreported.
  - The autopilot's starts always run in `auto`. A worktree it cannot prepare, a checkout with uncommitted changes and a start refused for good (a 4xx other than 409) are reported (`cause`), and the daemon decides whether and when the card is handed out again.
  - A command center start names no approval of its own, so the user's default applies, never `auto`. A worktree that cannot be made and a refusal waiting will not change (a 4xx other than 409, and a checkout that is not free) are reported to `POST /v1/command-center/starts/:startId/failed`, which ends the request; its row says why, and only a project's own chat is woken for it.
- **Schedules**: `daemon-schedules.md`. **Messages that start chats**: `triggers-slack.md`. Both start through `fire-start.ts` and ask their own oracle through `finished-fires.ts`.
