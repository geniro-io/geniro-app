---
description: The manager on Chats, the Inbox (Needs you), and the cards about other threads
paths:
  - "apps/ui/src/renderer/command-center/**"
  - "apps/ui/src/renderer/chats/agent-event-*"
  - "apps/ui/src/renderer/chats/thread-event-card*"
  - "apps/ui/src/renderer/chats/thread-row-*"
  - "apps/ui/src/renderer/chats/thread-answer-card*"
  - "apps/ui/src/renderer/chats/thread-start*"
  - "apps/ui/src/renderer/chats/thread-reply*"
  - "apps/ui/src/renderer/chats/work-rows*"
  - "apps/ui/src/renderer/chats/work-reading*"
  - "apps/ui/src/renderer/chats/claimed-finishes*"
  - "apps/ui/src/renderer/chats/start-groups*"
  - "apps/ui/src/renderer/chats/unsent-replies*"
  - "apps/ui/src/renderer/chats/settings-notice*"
  - "apps/ui/src/renderer/chats/rows-shown-on-cards*"
  - "apps/ui/src/renderer/chats/screen/use-manager-dock*"
  - "apps/ui/src/renderer/tab-records*"
  - "apps/ui/src/renderer/components/list-rest*"
  - "apps/ui/src/renderer/chats/settings-attention*"
  - "apps/ui/src/renderer/components/thread-archive*"
---
# The manager, the Inbox and thread cards

## The manager on Chats

- There is no Command center page (user decision): no map, no feed of every thread, no thread windows.
- The manager's chat is `Chats` with `hosted`, drawn through `ManagerPane`, never opened as one of the main `Chats` runs: the daemon lists it in no chat list, so the queue's own check would take it for a deleted thread and erase the queue.
- The manager's message box is an ordinary chat's, with the same controls: a hosted surface gets no composer of its own (user decision).
- While the manager has the page to itself the thread under it is not open: not read, not notified as watched. It can stand in one half beside a thread, which then is open; a half is no thread window.
- The projects' plugins shown in the manager's chat are no threads and ask for nothing: no part in the Inbox, in any count or in the Manager row, and never a block of their own in the chat list (user decision).
- A press on a request of the manager's first screen puts it in the message box and never sends it.
- A thread opens in Chats alone: there is no second way into one.
- The manager is one for every project (user decision): neither header carries a project list.
- Archiving from a card goes through the one `ThreadArchiveContext`, which wraps the gallery and the manager's chat alone: around all of Chats it would add Archive to other threads' cards in ordinary transcripts.

## The Inbox

- Every surface that says what waits shows the `needsYou` of the one reading (`InboxHost`); never count again beside it. Cards are counted, not threads.
- A decision whose thread the board still holds as working says it can wait on every surface that names it (`stillWorkingOf`, user decision).
- `needsYou` holds questions, approvals, terminals to close, answers and replies not sent, decisions, failures and the user's items (user decision).
- **The stack** (`inbox-stack.tsx`) is the first item inside the list's own scroller, one block with the manager, whose row is its head and never moves. It is the first card with the edges of the next ones under it, the same whatever the list shows: no one-line form. The card is a preview with no buttons of its own: a press opens it. With nothing left the card fades, with no words in its place (user decisions).
- The block's height depends only on whether there are none, one or more cards, never on scrolling (user decision). When it changes: at the top of a resting list it moves once; scrolled past, it changes at once and the rows in sight stay; otherwise it waits (`use-stack-motion.ts`). Rows of the chat list around the stack move by `transform` after one layout, never by an animated height. A list still rolling is stopped first, or Safari loses the scroll correction. The end of a touch is heard on the element it began on, which may have left the list meanwhile.
- The cards of the open Inbox (`attention-gallery.tsx`) stand side by side in the track, none of them sticky, or Safari returns to the first card after any layout.
- Archive (the chat) and Hide (the card alone) are always two presses (user decision). On a phone, where Reply leads and the chat can be archived, Archive stands on the row in Open chat's place, which waits in ⋯ with Hide (user decision). A decision's `dismiss` reads Got it everywhere, and the card says what is asked and since when first, before what happened (user decision).
- Nothing an agent said in an earlier turn is quoted above a card (user decision): folded, its messages show only the asking turn's last one, and Show messages names the rest as an earlier turn's. A card that says itself why it asks (`knowledgeStepOfRow`) quotes none and keeps Show messages at its end.
- A Reply that did not go out is held on this device and survives a reload (`unsent-replies.ts`). No listed reply is ever evicted.

## Events and thread cards (the manager's chat)

- A Done or failure row and the Inbox card are drawn from one record, the board's live card (user decision). A row's fate line is decided only in `chats/thread-row-fate.ts`, from the row's own facts, and a row keeps its own outcome through later acts on its thread.
- **The chats the manager started** are live rows where it started them (`chats/work-rows.tsx`, user decision): one block a group, a row each from its start to its report. The row stacks by the width of its block (`compact:`), never the window's.
- A destination's sign-in is never offered on a paired device.
