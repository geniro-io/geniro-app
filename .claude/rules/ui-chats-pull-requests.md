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

- A thread's pull requests are only those it opened or its CLI recorded it touching, addressed by URL through `use-thread-pull-requests.ts`, the only source for the panel, the sidebar and the shelf. Never a branch-scoped list.
- A ref whose state is not known never draws a state glyph: Reading…, Status unavailable, or Not found, each with its reason in the row itself, since a touch screen shows no tooltip.
- Checks are worded as CI, so they never read as the thread's own state.
- The line under an open pull request and its switches stand in the inspector, the shelf list and a card's result, never in the command center's list, the review screen or the sidebar.
- The shelf chip never takes a coloured ground: a pull request with failing checks or a conflict adds one warning mark after its words, and the tooltip and accessible name say which and what (user decision).
- Settled pull requests fold behind one line (`settled-pull-requests.tsx`, the only test and wording for it): always in the shelf's list, a lone one included, shut each time it opens (user decision).
- Merge (`use-pull-request-merge.tsx`, `merge-pull-request-dialog.tsx`) is the user's alone. Whether it is offered is `mergeOfferOf` (`shared/pull-request-offer.ts`), asked by the row and again by Electron main right before the command. Nothing in the merge dialog moves or changes its name after the first frame. The dialog is drawn by the screen, not by the list that opened it, which may close under it.
- The fix switches are the user's alone, and are shown disabled in an archived thread.

## Stage progress

- Every stage graph is the one `components/stage-graph.tsx`; a spec awaits `__tests__/settle-stage-graphs.ts`.
