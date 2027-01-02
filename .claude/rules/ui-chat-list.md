---
description: The chat list and system notifications — unread, what waits, scope, archive, what a banner may say
paths:
  - "apps/ui/src/renderer/notifications/**"
  - "apps/ui/src/main/notifications/**"
  - "apps/ui/src/renderer/chats/chat-list-*"
  - "apps/ui/src/renderer/chats/screen/chat-list-*"
  - "apps/ui/src/renderer/chats/screen/use-chat-sections*"
  - "apps/ui/src/renderer/chats/screen/use-run-groups*"
  - "apps/ui/src/renderer/chats/waiting*"
  - "apps/ui/src/renderer/chats/unread*"
  - "apps/ui/src/renderer/chats/use-unseen-runs*"
  - "apps/ui/src/renderer/chats/use-waiting-*"
  - "apps/ui/src/renderer/chats/group-header*"
  - "apps/ui/src/renderer/chats/run-list-pages*"
  - "apps/ui/src/renderer/chats/chat-row-*"
  - "apps/ui/src/renderer/command-center/board-attention*"
  - "apps/ui/src/renderer/chats/use-chat-run*"
---
# Chat list and system notifications

## The chat list

- Report "seen" only while the thread is actually watched (`useWindowWatched`). Two open chats are both watched, but a half that waits for room is not.
- What waits on the user is `chats/waiting.ts` over `boardWaitsOf`, one reading for every count, badge and ⇧⌘J. It never moves a row by itself (user decision).
- A flag never replaces or changes the thread's live state: state and flag stand side by side (user decision).
- Neither a scope switch nor the dates on show (**Today** and the rest, user decision) ever close the open thread: only the archive takes it away. A change to a row goes through `patchRuns` or `placeRun`, which reach the rows kept off the list too. Row actions read `run.archivedAt`, never the scope.
- The row is one activatable element, so nothing inside it may be a control.
- Drafts, the queue and turn-end banners stay per device.

## System notifications

The renderer decides when (`renderer/notifications/run-notifications.ts`); `main/notifications/` decides whether and posts, and `notifier.ts` is the only file that touches a notification API (Electron's `Notification`, never `node-notifier`).

- The rules read display statuses, never the daemon's row, over `runs + offScopeRuns`, because "absent" reads as deleted.
- Every banner about a thread is one event of `NOTIFICATION_EVENTS`, never two: a finish that recorded something for the user, and `notify_user`, are a decision.
- A paired phone never posts, tests or counts a banner. Electron cannot read the macOS permission: main keeps only what macOS last answered, and it is never called allowed before a post was answered.
- Whether a turn's end is final is never guessed with a timer.
- A plugin's message is the event `plugin`. It names no thread and carries only the plugin's name and how many items wait, never their words.
- The banner of a share never carries its link.
