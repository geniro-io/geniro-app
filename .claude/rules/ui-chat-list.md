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
---
# Chat list and system notifications

## The chat list

- The unread mark is the daemon's: `attentionAt` later than `seenAt`, both only moving forward. Report "seen" only while the thread is actually watched (`useWindowWatched`).
- How far a thread was read is the daemon's too: `lastReadRootSeq`, one position for every device, apart from the unread mark (`ui-chats-transcript.md` → _How far a thread was read_).
- What waits on the user is `chats/waiting.ts` over `boardWaitsOf`, one reading for every count, badge and ⇧⌘J. It never moves a row by itself (user decision). A `decision` wait carries its words, and the strip above the composer draws those, never the run row's, so the label cannot stand without them.
- A flag never replaces or changes the thread's live state (user decision): state and flag stand side by side.
- An unknown run is adopted by fetching that one row, never by re-listing, and only on an announce of it doing something. `placeRun` re-files a row; `dropRun` is for permanent delete only; neither re-lists.
- Neither a scope switch nor the dates on show (**Today** and the rest, user decision) ever close the open thread: only the archive takes it away. A change to a row goes through `patchRuns` or `placeRun`, which reach the rows kept off the list too. Row actions read `run.archivedAt`, never the scope.
- The archive and Show all are paged by last activity (`order: 'activity'`), the order the list draws; the desk never is paged.
- Archive is the row action; permanent delete exists only inside the archive. Archiving a running chat asks first, because it cancels the turn. Deleting a group releases its chats.
- Auto-file matches the longest `autoCwd` segment-wise, and a team claim outranks a folder's; adding a rule does not sweep existing chats.
- The row is one activatable element, so nothing inside it may be a control. A group header's state comes from its rows' badges, never the daemon's `status`.
- Drafts, the queue and turn-end banners stay per device.

## System notifications

The renderer decides when (`renderer/notifications/run-notifications.ts`); `main/notifications/` decides whether and posts, and `notifier.ts` is the only file that touches a notification API (Electron's `Notification`, never `node-notifier`).

- The rules read display statuses, never the daemon's row, over `runs + offScopeRuns`, because "absent" reads as deleted. `notificationsEnabled` and `notificationEvents` are read at the moment of posting.
- Every banner about a thread is one event of `NOTIFICATION_EVENTS`, never two (`notificationEventOf`): a finish that recorded something for the user, and `notify_user`, are a decision. Other notices follow `notificationsEnabled` alone.
- What the user is watching is still sent to main (`watched`), which posts nothing for it. A phone never posts, tests or counts. Electron cannot read the macOS permission: main keeps only what macOS last answered, in memory, and it is never called allowed before a post was answered.
- The Dock count is the one "needs you" number (`needsYou`, `ui-command-center.md` → _The Inbox_; `useDockBadge`), sent by the desktop window alone; main clears it when that window's page is gone.
- A run seen for the first time never notifies. A cancelled turn is not announced; a failed one is. The open chat is withheld only while the window has focus and Chats is on screen.
- A turn output of a still running monitor opened (`hostTurn`) is a `monitor` event, off by default.
- A turn that ends with a command still running is announced provisionally and withdrawn if the run goes back to work, unless its agent marked its answer or recorded the outcome. Never guess with a timer.
- A plugin's message is the event `plugin`, on by default, posted when the plugin wrote it and withheld while the manager's chat is watched. It names no thread, carries only the plugin's name and how many items wait, never their words, and opens the manager's chat.
- Each daemon-raised notice (`notify_user`, a share sign-in, a resource alert, filed lessons) is posted once; a share's never carries the link.
