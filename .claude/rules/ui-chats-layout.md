---
description: Chats page — thread UI memory, the thread inspector, browser pane and side panes, what looks redundant but is not, the manager on Chats, the Inbox and what not to reintroduce
paths:
  - "apps/ui/src/renderer/chats/thread-ui-memory*"
  - "apps/ui/src/renderer/chats/panel-flags*"
  - "apps/ui/src/renderer/chats/agents-panel*"
  - "apps/ui/src/renderer/chats/browser/**"
  - "apps/ui/src/renderer/chats/goals-history*"
  - "apps/ui/src/renderer/chats/details-rows*"
  - "apps/ui/src/renderer/terminal/terminal-dock*"
  - "apps/ui/src/renderer/chats/notes-dialog*"
  - "apps/ui/src/renderer/chats/composer-shelf*"
  - "apps/ui/src/renderer/chats/shelf-*"
  - "apps/ui/src/renderer/chats/waiting-messages-strip*"
  - "apps/ui/src/renderer/chats/plugin-strip*"
  - "apps/ui/src/renderer/chats/thread-inspector*"
  - "apps/ui/src/renderer/chats/chat-header*"
  - "apps/ui/src/renderer/chats/chat-place-menu*"
  - "apps/ui/src/renderer/chats/thread-details*"
  - "apps/ui/src/renderer/chats/chat-list-*"
  - "apps/ui/src/renderer/chats/chat-row-agents*"
  - "apps/ui/src/renderer/components/list-rest*"
  - "apps/ui/src/renderer/chats/chat-row-look*"
  - "apps/ui/src/renderer/chats/group-header*"
  - "apps/ui/src/renderer/chats/subagent-block*"
  - "apps/ui/src/renderer/chats/task-list*"
  - "apps/ui/src/renderer/chats/scroll-follow*"
  - "apps/ui/src/renderer/command-center/**"
  - "apps/ui/src/renderer/components/browser-occlusion*"
  - "apps/ui/src/renderer/components/color-rename-menu*"
  - "apps/ui/src/renderer/chats/screen/use-inspector-panel*"
  - "apps/ui/src/renderer/chats/screen/thread-inspector-pane*"
  - "apps/ui/src/renderer/chats/screen/use-composer-shelf*"
  - "apps/ui/src/renderer/chats/screen/chat-list-*"
  - "apps/ui/src/renderer/chats/screen/use-chat-sections*"
---
# Chats — layout, thread UI memory, the manager and the Inbox

A line marked (user decision) is not reopened without asking the user.

## Thread UI memory (`chats/thread-ui-memory.ts`)

- Folds are remembered per thread, keyed by the row they belong to, never by an index. Only a press writes. Which hook to use: `renderer-components.md` → _The one home for…_.
- Not per thread on purpose: the context readout's drill-downs and the builder palette.

## The header, ⋯ and Details (user decisions, 2026-12-27)

- The open chat's header holds its title, the mark of the messenger that started it (user decision, 2026-12-30), one state, the goals proven, Details and ⋯, nothing else. On a phone it is two lines, and ⋯ opens Details, with the chat's actions and what its row in the list offers (pin, colour, group) at the foot.
- An action on the chat is a row of ⋯ and of the foot of a phone's Details, both from `header-actions.tsx`, never a button beside the title. A system chat keeps one text button there, its source or its first own action. The foot leaves out what the list above it already opens, and says in a line that the browser and the terminal are on the Mac.
- What a chat has besides its shelf chips is a row of Details, never a chip over the message box and never a figure in the header again.
- The rows that change a chat's place are built in `chat-place-menu.tsx` for the list and for ⋯ alike.

## Details, the thread inspector (user decisions, 2026-12-27)

- One list (`thread-details.tsx`), never tabs again; a row opens its page in the same column with Back (`thread-inspector.tsx`), and the page is remembered per thread. It never opens by itself, not even on an artifact, and only its own button and what lives only in it open it.
- Agents, Goals, History, Notes, and Time and cost are always in the list. Any other row is there only while it has something to show and joins in its own fixed place, never reordering the rest. A remembered page with nothing left to show falls back to the list without being forgotten.
- The CLI, the account and what pins it are on the agent's own page, each agent its own; the last row of the list is the project or the folder alone, and a chat with neither has no such row (user decision 2026-12-28).
- No Context row: the composer's ring opens the whole readout. The switch that fixes a thread's pull requests is also in ⋯, since its row is not there before the first pull request.
- An agent's page, its card in the transcript and its lane in Time and cost take one avatar colour, from the member's id; a chat's only agent has its name and its CLI's glyph in all three.
- It is always a column beside the thread, never a sheet over it: the chat list folds first, then a newer side pane replaces the older, then the thread gives up width. On a phone it is a full-screen page.
- Reads are gated on their page being shown (`onProcessesShown`, `mcpOpen`), never on the inspector being open.
- A command an agent runs, a monitor's included, has no text anywhere in Details or in what opens from it (Output, the Stop question, Time and cost): it is named by its process (`named-by-process.ts`, user decision 2026-12-30), and what an agent does, waits for or ran last is said without it (`withoutCommand` and `whatWithoutCommand` in `agent-standing.ts`, `hidesCommands` on a call's card). A tool's name counts as a command unless it is an identifier: Cursor names a command by the command itself. The transcript, the shelf and the conversation in a call's own window keep the command; the state in that window's header does not.
- A goal being typed is kept per thread (`goal-drafts.ts`), never in the page that draws its field: a look at History must not lose it.
- The plugins' page stays mounted, hidden, so what the reader typed in a plugin's page stays; the timer is the thread's (`plugins.md` → _Renderer_).
- History is the thread's one overview; there is no timeline popover. A team's notes count is one figure (`teamNoteCount`), never a list's length.
- On a phone Back leaves one thing at a time: an agent's page, the agents, Details, the chat.

## Pages and the terminal on the Mac (user decision, 2026-12-27)

- Changes, a linked file and an artifact are pages over the app's content (`Dialog` with `page` and `fullScreen`), with Back at the left; the title bar and the main menu stay in reach. A press there leaves the page through `use-leave-windows.tsx`, which asks first over typed text.
- The terminal stands at the foot of the open chat's own column, so Details keeps its height, and at the foot of the window on any other page. It is moved whole (`terminal-dock.tsx`): a remount would end every shell.

## Browser pane (`chats/browser/`)

- Tabs and cookies are each thread's own, and the pane holds no state beyond what main reports. On a paired device there is no pane.
- Main draws the page over a placeholder, so every overlay primitive reports while open (`components/browser-occlusion.ts`) and the pane swaps the view for a still. A new overlay that skips this is drawn under the page. The one exception is the pane's own full-screen view (`coversBrowser={false}`).
- It opens by itself only for a tab an agent just opened, once, and when it docks back from its own window.
- The thread is never narrower than 560px beside it unless the window cannot hold both.
- A chat link opens in the pane only while the pane is open, else in the system browser. A link to a local path is a file link (`chats/file-link.ts`, `network-constraints.md` item 3).
- The user's rename or recolour of a tab is kept from every later agent label.

## Looks redundant, is not

- The task list in both the transcript and the inspector (the user wants both). The shelf's Steps, Changes, pull requests, Watching and Agents restate Details on purpose; nothing else does.
- **Agents under a chat** (user decision 2026-12-31): an ordinary chat's agents stand under its row, one line each, four at most, the last then counting the rest by state with what needs the user first (`chat-row-agents.tsx` over `RunDto.agentRows`). They are rows of their own, never a part of the chat's press; one opens that agent's conversation. Their words are `agentRowStanding`'s, a thread's own. A saved team's run has none. A group that changes its height waits until the list is at rest and leaves what is in view where it was (`components/list-rest.ts`, shared with the Inbox stack).
- A chat that started agents stays a chat in every word (`isSavedTeamThread`): "Message the agent…", "2 agents", "Delete chat", "Archive this chat?", and its own agent goes by its CLI’s name everywhere: the daemon names it so in the run's team (`shownNameOf`), and the composer finds it by `CHAT_LEAD_ID`.
- The chat-list row itself is two lines (owner decision); do not add a third. Every row keeps its state glyph, and only the open row has a bar at its left edge (user decision 2026-12-27). Classes shared by a chat, the Manager and the section headers: `chats/chat-row-look.ts`. Marks stand at the right end of the second line, except a waiting decision: its flag and word are one badge at the start of that line (user decision 2026-12-30). Who runs the chat is not on the row. A search hit is drawn from the same row parts (`chats/thread-row-parts.tsx`), never the folder path.
- The ⋯ of a row and of a group stays on a phone beside the long press (`components/use-long-press.ts`), which is only a second way to it.
- One button beside the list's title holds everything that narrows it (`chats/chat-list-menu.tsx`): what is shown, dates, project, the Needs you card's switch, New group. Never a row of filters under the header (user decision 2026-12-27). Move up and Move down stand only where the user's own order holds: pinned chats and groups. A pin the list does not show keeps its place when the shown ones are reordered.
- The tail `ResizeObserver` watches the scroller itself as well as its children, because a shrinking viewport fires nothing else.
- The composer shelf holds Steps, Changes, pull requests (user decision 2026-12-27) and, last and only while a monitor runs, Watching, with each monitor's command, time and Stop (user decision 2026-12-30: in Details alone nobody found it), and reserves its height. When their words do not fit, the pull request chip drops its words first, and only then all fold to glyph and figure (`useShelfFit` sets `data-shelf-compact`; words take `SHELF_LABEL_CLASS`), then Changes drops its figure (`SHELF_LAST_TO_GO_CLASS`), so Watching stays in sight on a phone; glyphs that still do not fit scroll sideways, under an edge arrow (a phone has none and swipes, its fade washed amber while a chip past it needs the user — user decision 2026-12-23). What else a chat has is a row of Details, never another chip. The manager's chat adds Chats at work, first, with Permission before it while one stands (user decision 2027-01-01), and its Watching counts what its threads watch too.
- What asks for a press now — an agent's buttons, a promised continue, the queue, messages that wait (`waiting-messages-strip.tsx`), the plugins' line (`plugin-strip.tsx`), an error — stands over the shelf in one block (`composer-lines`), each only while there is one. The whole block leaves while an answer is typed under a phone's keyboard. A long message that leaves it no room there, and a search of the chat, take all of it but the queue's count and Pause (`use-room-over-keyboard.ts`): it goes out by itself, so its Pause stays in reach (an answer needs none, the card it is for holds the queue). A phone's shelf leaves while a card that waits stands open (`data-request-open`), unless a monitor runs: Watching is never out of reach. Every item is one chip look (`shelfChip`): a reading is a counter, a press is an action.
- An agent's buttons (`action-chip.tsx`) take that place, never the shelf's row (user decision 2026-12-30): the line starts at the chips' left edge with no divider, one button shows its whole label and wraps rather than cut it, and several are one "N actions" chip whose list has every label whole.

## Do not reintroduce (user decisions)

- Centring the landing view on the window; always-visible controls for an absent axis; the run's folder in the composer (it belongs in the header).
- A list of finished threads above the manager chat's composer: they are the Inbox's.
- A timeline strip on the chat screen or inside `subagent-block.tsx`.
- A Command center page: its map, its feed of every thread, its thread windows (user decision 2026-12-26).
- A second list of the Inbox's cards, a Later pile, a stack that shrinks or pins itself while the list scrolls, an answer sent straight from the list.

## The manager on Chats

- There is no Command center page (user decision 2026-12-26): no map, no feed of every thread, no thread windows. `#/command-center` and a search hit in the manager's chat open the Manager row on Chats.
- The manager's chat is `Chats` with `hosted`, drawn through `ManagerPane` into the slot of the main `Chats`, never opened as one of its runs: the daemon lists it in no chat list, so the queue's own check would take it for a deleted thread and erase the queue. It stays mounted, hidden, once opened, and mounts at once when a stored queue waits, since its queue goes out only while it is there. It is never mounted before the board names a manager: opening it would make one.
- The manager's message box is a chat's own (user decision 2027-01-01): same look, model chip, `+` menu with the saved prompts, states and hints. A hosted surface gets no composer look or control set of its own; `HostedThread` only lends it words and callbacks.
- While the manager is open the thread under it is not open: not read, not notified as watched.
- The manager's chat shows the plugins of every project in the plugins' line and Details, grouped by project (`plugins.md`). They are no threads and ask for nothing: no part in the Inbox, in any count or in the Manager row, and never a block of their own in the chat list (user decision, 13).
- With nothing said yet the chat opens on its first screen (`command-center/manager-first-screen.tsx`): up to three requests made of the user's own agents, chats and projects, which a press puts in the message box and never sends.
- The Manager row is always there, first, whatever the filter; it is neither moved nor archived and takes no part in ⇧⌘J. It is marked only by a question of the manager's own (`managerAwaiting`) or a turn of its own that failed (`managerFailed`, a card in Needs you like any failed chat's, though no board lists it), never by a thread's question relayed into its chat, which is counted at its thread.
- A thread link in the manager's chat, a card or a row of Chats at work opens the thread in Chats. There is no second way into a thread.
- The manager is one for every project (user decision 2026-12-28): neither header carries a project list, and a project's chat opens only from Change with chat on the project's page.
- Archiving from a card asks first and offers Undo, through the one `ThreadArchiveContext`, which wraps the gallery and the manager's chat alone: around all of Chats it would add Archive to other threads' cards in ordinary transcripts. Undo puts the thread back in its pin slot (`unarchiveChat`'s `pinnedPosition`).

## The Inbox

- **One reading** (`InboxHost`, in the shell): `use-attention-cards.ts` over the board, the open requests, the reviews, the notices and the user's items, held in `InboxStore`. The card, the rows' words, the Needs you filter, Chats, the title bar, a phone's thread header and the Dock all show its `needsYou`; never count again beside it. Cards are counted, not threads. While a source of the number is unread or failed the number is not shown, never 0; the reviews and the unread marks are none of them, so their failure is said beside the known number.
- A decision whose thread the board still holds as working says it can wait on every surface that names it (`stillWorkingOf`, user decision 2026-12-30); a question, an approval and a thread that only left a command behind its finish never do: once the turn has ended a command counts only when it started after the flag (with no flag, after the recorded outcome), and not when either time is missing. In the Needs you card the note stands in the pinned foot, so a thread stopping or waking under an open card moves no text and no button; over an open reply box it is a short line, and the box's wrapper never depends on the note, or the field would be drawn again under the user's typing.
- `needsYou` holds questions, approvals, answers and replies not sent, decisions, failures and the user's items (user decision 2026-12-28). A finished thread that asks nothing is `later`, unread or without a mark, as reviews and notices are: it stays a card after everything counted, in no number, until it is read or dismissed. Opening a finished thread takes it out, on every device; a decision and a failure stay until dealt with. A thread that only replied or finished stands under New replies with a dot.
- The title bar's button lists what its number counts (`inboxWaitsOf`) on hover and press, over no tooltip; ⇧⌘J still goes straight to the most urgent, past every finish that asks nothing. A phone's header button only jumps.
- **The stack** (`inbox-stack.tsx`) is the first item inside the list's own scroller (user decision), one block with the manager: the Manager row is the head of the card, on one surface, and never moves whether none, one or more cards stand under it (user decision 2026-12-30). With nothing left the card fades and the row stays alone, with no words in its place. The card gets no handler that answers anything: a press only opens it, with the pressed option marked when no answer was begun. A question of the manager's own is said once: on the card while it is the first one, else in its row. It is the first card with the edges of the next ones under it (user decision 2026-12-28), the same whatever the list shows: no one-line form.
- The block's height depends only on whether there are none, one or more cards, never on scrolling (user decision). The last card dealt with in the Needs you window stays under it until the window closes, so it is seen to go. Before the first read the card's grey bars always stand there, as high as the cards were last time: an unread Inbox never looks like an empty one. Keyboard focus held by a card that leaves, dealt with here or elsewhere, goes to the next card, else to the manager's row. When it changes: at the top of a resting list it moves once; scrolled past, it changes at once and the rows in sight stay; otherwise it waits (`use-stack-motion.ts`). Rows move by `transform` after one layout, never by an animated height; what leaves is a copy drawn over its old place (`stack-card-motion.ts`), 400 ms for the last card, played once. A list still rolling is stopped first, or Safari loses the scroll correction. The end of a touch is heard on the element it began on, which may have left the list meanwhile.
- The Needs you card switch in the list's button hides it on this device alone, and the button then carries the number.
- **The open card** (`attention-gallery.tsx`) is one window, 600px wide on a desktop and the whole page on a phone: its head holds the name, the place among the cards, the arrows and the close, and `AttentionFrame` gives every card the same scrolling body over the same foot, so the main button never moves from one card to the next. A card's footer is drawn on that foot (`CardFootProvider`), Open chat last, or on a phone Archive in its place. The cards stand side by side in the track, none of them sticky, or Safari returns to the first card after any layout. No `touch-action` on the track or a card: it kills the tablet swipe. Action buttons ignore presses for the first 300 ms after a card comes up.
- Whatever leaves a card for another page closes the Inbox, which stands over every page: a thread, Memory, Knowledge, a link in a card's words, a notification.
- Cards are drawn by the manager chat's own components. Kinds, icons and hues come from the one map `attention-kinds.ts`.
- Needs decision is read from `needsYou`, never inferred from text. Action order is one everywhere (`inboxActionsOf`); Archive (the chat) and Hide (the card alone) are always two presses (user decision 2026-12-27). On a phone every press is 44px tall, and where Reply leads and the chat can be archived, Archive stands on the row in Open chat's place, which waits in ⋯ with Hide (user decision 2026-12-30); elsewhere Archive waits in ⋯. A decision's `dismiss` reads Got it, on the card, in ⋯ and above the message box, and on the card stands beside Reply on the phone too; the card says what is asked and since when first, before what happened (user decision 2026-12-31). A decision's age counts from when it was asked (`decisionAt`), never from the thread's last activity.
- A Reply that did not go out is held on this device and survives a reload (`unsent-replies.ts`: reason, id, text, pictures within a size budget). While one is listed or on its way, the thread's box reads and writes that record alone, words and pictures together; the stored draft holds only what was never sent, and takes the words back on Hide. One cut off mid-send by a reload reads as not confirmed and goes again under its id. Whatever storage has no room for is named in the card, and no listed reply is ever evicted. Its thread is listed as Not sent (`unsent-reply`) while no finished or failed card holds it, until the Reply lands or Hide, which forgets the reason alone; emptying the field never removes the card.
- Each tab writes only its own records (`tab-records.ts`), so two tabs never overwrite each other's; another's record goes only while it still holds a version sent or dismissed here (same message id, words and pictures, or what was reworded from it), or with its thread, so an unsent edit made elsewhere stays. A thread deleted unheard is forgotten (Reply and draft) once a load or reconnect reads it as gone; an archived or unreadable one is kept.
- What was typed or queued in a thread's card on the old map is moved into that thread's own draft and queue once, before Chats mounts (`retire-thread-cards.ts`).