---
description: Chats page — two chats side by side, the header and ⋯, Details (the thread inspector), pages and the terminal, the browser pane, the composer shelf, chat rows, what not to reintroduce
paths:
  - "apps/ui/src/renderer/chats/thread-ui-memory*"
  - "apps/ui/src/renderer/chats/panel-flags*"
  - "apps/ui/src/renderer/chats/agents-panel*"
  - "apps/ui/src/renderer/chats/split-*"
  - "apps/ui/src/renderer/chats/chats-split*"
  - "apps/ui/src/renderer/chats/screen/use-chats-page*"
  - "apps/ui/src/renderer/chats/browser/**"
  - "apps/ui/src/renderer/chats/goal-*"
  - "apps/ui/src/renderer/chats/goals-*"
  - "apps/ui/src/renderer/chats/details-rows*"
  - "apps/ui/src/renderer/chats/notes-dialog*"
  - "apps/ui/src/renderer/chats/team-note*"
  - "apps/ui/src/renderer/chats/composer-shelf*"
  - "apps/ui/src/renderer/chats/shelf-*"
  - "apps/ui/src/renderer/chats/action-chip*"
  - "apps/ui/src/renderer/chats/waiting-messages-strip*"
  - "apps/ui/src/renderer/chats/plugin-strip*"
  - "apps/ui/src/renderer/chats/thread-inspector*"
  - "apps/ui/src/renderer/chats/chat-header*"
  - "apps/ui/src/renderer/chats/header-actions*"
  - "apps/ui/src/renderer/chats/chat-place-menu*"
  - "apps/ui/src/renderer/chats/thread-details*"
  - "apps/ui/src/renderer/chats/named-by-process*"
  - "apps/ui/src/renderer/chats/chat-list-*"
  - "apps/ui/src/renderer/chats/chat-row-*"
  - "apps/ui/src/renderer/chats/group-header*"
  - "apps/ui/src/renderer/chats/task-list*"
  - "apps/ui/src/renderer/chats/screen/use-inspector-panel*"
  - "apps/ui/src/renderer/chats/screen/thread-inspector-pane*"
  - "apps/ui/src/renderer/chats/screen/use-composer-shelf*"
  - "apps/ui/src/renderer/chats/screen/chat-list-*"
  - "apps/ui/src/renderer/chats/screen/use-chat-sections*"
  - "apps/ui/src/renderer/terminal/terminal-dock*"
  - "apps/ui/src/renderer/components/browser-occlusion*"
  - "apps/ui/src/renderer/components/color-rename-menu*"
  - "apps/ui/src/renderer/components/list-rest*"
  - "apps/ui/src/renderer/chats/subagent-block*"
  - "apps/ui/src/renderer/chats/thread-row-parts*"
  - "apps/ui/src/renderer/components/use-long-press*"
---
# Chats — layout

A line marked (user decision) is not reopened without asking the user.

## Two chats side by side (user decisions)

- Only chats stand in a half: a thread, the manager or a new chat, on the Mac alone.
- A plain click opens in the half in use; the menu, ⌥-click and a drop open beside it. What a press inside a half or Tab activates, a focus the app moves by itself does not.
- Whatever takes the page to the other half takes the cursor there too, out of a browser page as well (`split.goTo`): what is typed never goes to the half left behind.
- The share of the halves is the device's, kept apart from the pair: the next pair opens at it.
- Who gives way: the list, the browser down to its least, the older of two side columns, then the half not in use, which waits behind its name. Changing the half in use moves and resizes nothing. The widths are one function (`split-room.ts`).
- Whether Details and the browser stand is the pair's, not each thread's, and both belong to the half in use; over a new chat or the manager they stay on the thread beside it until the manager's own Details are opened.
- The terminal stands under both halves.

## The header, ⋯ and Details (user decisions)

- The open chat's header holds its title, the mark of the messenger that started it, one state, the goals proven, Details and ⋯, and × while two chats are open, nothing else. On a phone ⋯ opens Details, with the chat's actions at the foot.
- An action on the chat is a row of ⋯ and of the foot of a phone's Details, both from `header-actions.tsx`, never a button beside the title.
- What a chat has besides its shelf chips is a row of Details, never a chip over the message box and never a figure in the header again.
- The rows that change a chat's place are built in `chat-place-menu.tsx` for the list and for ⋯ alike.

## Details, the thread inspector (user decisions)

- Details is one list (`thread-details.tsx`), never tabs again; a row opens its page in the same column with Back. It never opens by itself, not even on an artifact, and only its own button and what lives only in it open it.
- Agents, Goals, History, Notes, and Time and cost are always in the list. Any other row is there only while it has something to show, in its own fixed place.
- The CLI, the account and what pins it are on the agent's own page; the last row of the list is the project or the folder alone, and a chat with neither has no such row (user decision).
- No Context row: the composer's ring opens the whole readout.
- An agent's page, its card in the transcript and its lane in Time and cost take one avatar colour, from the member's id.
- Details is always a column beside the thread, never a sheet over it: the chat list folds first, then a newer side pane replaces the older, then the thread gives up width.
- A command an agent runs, a monitor's included, has no text anywhere in Details or in what opens from it: it is named by its process (user decision), and what an agent does, waits for or ran last is said without it. The transcript, the shelf and the conversation in a call's own window keep the command.
- History is the thread's one overview; there is no timeline popover.

## Pages and the terminal on the Mac (user decision)

- Changes, a linked file and an artifact are pages over the app's content (`Dialog` with `page` and `fullScreen`), with Back at the left; the title bar and the main menu stay in reach.
- With one chat open the terminal stands at the foot of its own column, so Details keeps its height, and at the foot of the window on any other page.

## Browser pane (`chats/browser/`)

- Tabs and cookies are each thread's own, and the pane holds no state beyond what main reports, but for the open search field. On a paired device there is no pane.
- Main draws the page over a placeholder, so every overlay primitive reports while open (`components/browser-occlusion.ts`) and the pane swaps the view for a still. A new overlay that skips this is drawn under the page. The one exception is the pane's own full-screen view (`coversBrowser={false}`).

## Looks redundant, is not

- The task list in both the transcript and the inspector (the user wants both). The shelf's Steps, Changes, pull requests, Watching and Agents restate Details on purpose; nothing else does.
- **Agents under a chat** (user decision): an ordinary chat's agents stand under its row, a few lines at most, the last then counting the rest by state with what needs the user first. A saved team's run has none.
- A chat that started agents stays a chat in every word (`isSavedTeamThread`), and its own agent goes by its CLI’s name everywhere.
- The chat-list row itself is two lines (user decision); do not add a third. Every row keeps its state glyph, and only an open row has a bar at its left edge (user decision), muted on the one not in use while two are open. Marks stand at the right end of the second line, except a waiting decision: its flag and word are one badge at the start of that line (user decision). Who runs the chat is not on the row. A search hit is drawn from the same row parts (`chats/thread-row-parts.tsx`), never the folder path.
- The ⋯ of a row and of a group stays on a phone beside the long press (`components/use-long-press.ts`), which is only a second way to it.
- One button beside the list's title holds everything that narrows it (`chats/chat-list-menu.tsx`), never a row of filters under the header (user decision).
- The composer shelf holds Steps, Changes, pull requests and, last and only while a monitor runs, Watching, with each monitor's command, time and Stop (user decision: in Details alone nobody found it). Chips that do not fit as glyphs scroll sideways under an edge arrow, which a phone does not have: it swipes, and its fade turns amber while a chip past it needs the user (user decision). What else a chat has is a row of Details, never another chip. The manager's chat adds Chats at work, first, with Permission before it while one stands (user decision), and its Watching counts what its threads watch too.
- What asks for a press now (an agent's buttons, a promised continue, the queue, messages that wait, the plugins' line, an error) stands over the shelf in one block, each only while there is one.
- An agent's buttons take that place, never the shelf's row (user decision): one button shows its whole label and wraps rather than cut it, and several are one "N actions" chip whose list has every label whole.

## Do not reintroduce (user decisions)

- Centring the landing view on the window; always-visible controls for an absent axis; the run's folder in the composer (it belongs in the header).
- A list of finished threads above the manager chat's composer: they are the Inbox's.
- A timeline strip on the chat screen or inside `subagent-block.tsx`.
- A second list of the Inbox's cards, a Later pile, a stack that shrinks or pins itself while the list scrolls, an answer sent straight from the list.
