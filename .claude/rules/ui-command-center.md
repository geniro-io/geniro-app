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
---
# The manager, the Inbox and thread cards

## The manager on Chats

- There is no Command center page (user decision): no map, no feed of every thread, no thread windows. `#/command-center` and a search hit in the manager's chat open the Manager row on Chats.
- The manager's chat is `Chats` with `hosted`, drawn through `ManagerPane` into the slot of the main `Chats`, never opened as one of its runs: the daemon lists it in no chat list, so the queue's own check would take it for a deleted thread and erase the queue. It stays mounted, hidden, once opened, and mounts at once when a stored queue waits, since its queue goes out only while it is there. It is never mounted before the board names a manager: opening it would make one.
- While the manager is open the thread under it is not open: not read, not notified as watched.
- The manager's chat shows the plugins of every project in the plugins' line and Details, grouped by project (`plugins.md`). They are no threads and ask for nothing: no part in the Inbox, in any count or in the Manager row, and never a block of their own in the chat list (user decision).
- With nothing said yet the chat opens on its first screen (`command-center/manager-first-screen.tsx`): a press on a request there puts it in the message box and never sends it.
- The Manager row is always there, first, whatever the filter; it is neither moved nor archived and takes no part in ⇧⌘J. It is marked only by a question of the manager's own (`managerAwaiting`) or a turn of its own that failed (`managerFailed`, a card in Needs you like any failed chat's, though no board lists it), never by a thread's question relayed into its chat, which is counted at its thread.
- A thread link in the manager's chat, a card or a row of Chats at work opens the thread in Chats. There is no second way into a thread.
- The manager is one for every project (user decision): neither header carries a project list, and a project's chat opens only from Change with chat on the project's page.
- Archiving from a card asks first and offers Undo, through the one `ThreadArchiveContext`, which wraps the gallery and the manager's chat alone: around all of Chats it would add Archive to other threads' cards in ordinary transcripts. Undo puts the thread back in its pin slot (`unarchiveChat`'s `pinnedPosition`).

## The Inbox

- **One reading** (`InboxHost`, in the shell): `use-attention-cards.ts` over the board, the open requests, the reviews, the notices and the user's items, held in `InboxStore`. The card, the rows' words, the Needs you filter, Chats, the title bar, a phone's thread header and the Dock all show its `needsYou`; never count again beside it. Cards are counted, not threads. While a source of the number is unread or failed the number is not shown, never 0; the reviews and the unread marks are none of them, so their failure is said beside the known number.
- A decision whose thread the board still holds as working says it can wait on every surface that names it (`stillWorkingOf`, user decision); a question, an approval and a thread that only left a command behind its finish never do: once the turn has ended a command counts only when it started after the flag (with no flag, after the recorded outcome), and not when either time is missing. In the Needs you card the note stands in the pinned foot, so a thread stopping or waking under an open card moves no text and no button; over an open reply box it is a short line, and the box's wrapper never depends on the note, or the field would be drawn again under the user's typing.
- `needsYou` holds questions, approvals, answers and replies not sent, decisions, failures and the user's items (user decision). A finished thread that asks nothing is `later`, unread or without a mark, as reviews and notices are: it stays a card after everything counted, in no number, until it is read or dismissed. Opening a finished thread takes it out, on every device; a decision and a failure stay until dealt with. A thread that only replied or finished stands under New replies with a dot.
- The title bar's button lists what its number counts (`inboxWaitsOf`) on hover and press; ⇧⌘J goes straight to the most urgent, past every finish that asks nothing. A phone's header button only jumps.
- **The stack** (`inbox-stack.tsx`) is the first item inside the list's own scroller, one block with the manager: the Manager row is the head of the card and never moves whatever stands under it. It is the first card with the edges of the next ones under it, the same whatever the list shows: no one-line form. With nothing left the card fades, with no words in its place (user decisions). The card gets no handler that answers anything: a press only opens it. A question of the manager's own is said once: on the card while it is the first one, else in its row.
- The block's height depends only on whether there are none, one or more cards, never on scrolling (user decision). Before the first read the card's grey bars always stand there: an unread Inbox never looks like an empty one. Keyboard focus held by a card that leaves goes to the next card, else to the manager's row. When it changes: at the top of a resting list it moves once; scrolled past, it changes at once and the rows in sight stay; otherwise it waits (`use-stack-motion.ts`). Rows move by `transform` after one layout, never by an animated height; what leaves is a copy drawn over its old place (`stack-card-motion.ts`). A list still rolling is stopped first, or Safari loses the scroll correction. The end of a touch is heard on the element it began on, which may have left the list meanwhile.
- The Needs you card switch in the list's button hides it on this device alone, and the button then carries the number.
- **The open card** (`attention-gallery.tsx`) is one window, the whole page on a phone; `AttentionFrame` gives every card the same scrolling body over the same foot (`CardFootProvider`), so the main button never moves from one card to the next. The cards stand side by side in the track, none of them sticky, or Safari returns to the first card after any layout. No `touch-action` on the track or a card: it kills the tablet swipe. Action buttons ignore presses just after a card comes up.
- Whatever leaves a card for another page closes the Inbox, which stands over every page: a thread, Memory, Knowledge, a link in a card's words, a notification.
- Cards are drawn by the manager chat's own components. Kinds, icons and hues come from the one map `attention-kinds.ts`.
- Needs decision is read from `needsYou`, never inferred from text. Action order is one everywhere (`inboxActionsOf`); Archive (the chat) and Hide (the card alone) are always two presses (user decision). On a phone, where Reply leads and the chat can be archived, Archive stands on the row in Open chat's place, which waits in ⋯ with Hide (user decision). A decision's `dismiss` reads Got it everywhere, and the card says what is asked and since when first, before what happened (user decision). A decision's age counts from when it was asked (`decisionAt`), never from the thread's last activity.
- A Reply that did not go out is held on this device and survives a reload (`unsent-replies.ts`: reason, id, text, pictures within a size budget). While one is listed or on its way, the thread's box reads and writes that record alone, words and pictures together; the stored draft holds only what was never sent, and takes the words back on Hide. One cut off mid-send by a reload reads as not confirmed and goes again under its id. Whatever storage has no room for is named in the card, and no listed reply is ever evicted. Its thread is listed as Not sent (`unsent-reply`) while no finished or failed card holds it, until the Reply lands or Hide, which forgets the reason alone; emptying the field never removes the card.
- Each tab writes only its own records (`tab-records.ts`), so two tabs never overwrite each other's; another's record goes only while it still holds a version sent or dismissed here (same message id, words and pictures, or what was reworded from it), or with its thread, so an unsent edit made elsewhere stays. A thread deleted unheard is forgotten (Reply and draft) once a load or reconnect reads it as gone; an archived or unreadable one is kept.
- What was typed or queued in a thread's card on the old map is moved into that thread's own draft and queue once, before Chats mounts (`retire-thread-cards.ts`).

## Events and thread cards (the manager's chat)

- Every agent-interaction event is ONE card, `AgentEventCard`, routed in `transcript-item.tsx` from structured rows (`agent-event-payload.ts`). One card per question: its answer is drawn on it (`pairCallAnswers`). A monitor's row with no end says running only while run state's `monitors` lists it, and states nothing otherwise.
- A Done or failure row and the Inbox card are drawn from one record, the board's live card (user decision). A row's fate line is decided only in `chats/thread-row-fate.ts`, from the row's own facts, and a row keeps its own outcome through later acts on its thread. A plain finish waits on the user too. A Done card whose thread works, asks or failed since says that instead of Done and offers no Hide or Archive (`reopenedKindOf`).
- The chats one message of the manager's names that still wait are one list (`command-center/manager-chat-list.tsx`), a row each with one button: a decision or a failure opens its card in Needs you, a finish opens the thread. A row and the Needs you card take their acts from one place (`use-chat-card-actions.tsx`); a settled one folds to its fate line.
- A thread's report is the board's (`CommandCenterCard.report`), never `RunDto.lastMessage`, which may be the user's.
- A card's one way into its thread is Open chat, drawn by `ThreadCardActions` in a transcript and by `OpenChatButton` in the Needs you window, never a button of the card's own.
- **The chats the manager started** are live rows where it started them (`chats/work-rows.tsx`, user decision): one block a group, a row each from its start to its report, with the presses of any chat's row in the same state (`useManagerChatEnd`). How one stands is read in `work-reading.ts` from the board's live card, never from the start's own rows. The finish a row shows is drawn nowhere else (`claimed-finishes.ts`); a finish of a chat the manager did not start, and a later one, stay rows of their own. The row stacks by the width of its block (`compact:`), never the window's. A row above the reader that changes its height by itself, here or in any chat that started others, moves nothing on screen (`steady-transcript.ts`), and an opening waits for the groups it draws. A refused `start_thread` is a step of the agent's, never a row.
- `answer_question` draws `ThreadAnswerCard`: what was answered for the user, or why nothing was sent. In the thread the answered card names the manager and the user's own words (`userWords`).
- Reply is a card's message box with its own per-device draft, never a second chat. Its staged pictures and failed-send reason live by run id outside the component, so neither a closed card nor a reload loses them. A reply changed while it was on its way stays whole, words and pictures; pictures only added meanwhile stay alone.
- Settings notices (`settingsNotice` rows) are drawn from the readings Settings itself uses and disappear once resolved or dismissed on any device. A destination's sign-in is never offered on a paired device.
- A host row whose whole sentence a loaded card already says is not drawn (`rowsShownOnCards`), matched on the exact sentence and row shape.
