---
description: Chats page — the header and ⋯, Details (the thread inspector), pages and the terminal, the browser pane, the composer shelf, chat rows, what not to reintroduce
paths:
  - "apps/ui/src/renderer/chats/thread-ui-memory*"
  - "apps/ui/src/renderer/chats/panel-flags*"
  - "apps/ui/src/renderer/chats/agents-panel*"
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
---
# Chats — layout

A line marked (user decision) is not reopened without asking the user.

## The header, ⋯ and Details (user decisions)

- The open chat's header holds its title, the mark of the messenger that started it, one state, the goals proven, Details and ⋯, nothing else. On a phone ⋯ opens Details, with the chat's actions at the foot.
- An action on the chat is a row of ⋯ and of the foot of a phone's Details, both from `header-actions.tsx`, never a button beside the title. A system chat keeps one text button there. The foot says in a line that the browser and the terminal are on the Mac.
- What a chat has besides its shelf chips is a row of Details, never a chip over the message box and never a figure in the header again.
- The rows that change a chat's place are built in `chat-place-menu.tsx` for the list and for ⋯ alike.

## Details, the thread inspector (user decisions)

- One list (`thread-details.tsx`), never tabs again; a row opens its page in the same column with Back (`thread-inspector.tsx`), and the page is remembered per thread. It never opens by itself, not even on an artifact, and only its own button and what lives only in it open it.
- Agents, Goals, History, Notes, and Time and cost are always in the list. Any other row is there only while it has something to show and joins in its own fixed place, never reordering the rest. A remembered page with nothing left to show falls back to the list without being forgotten.
- The CLI, the account and what pins it are on the agent's own page, each agent its own; the last row of the list is the project or the folder alone, and a chat with neither has no such row (user decision).
- No Context row: the composer's ring opens the whole readout. The switch that fixes a thread's pull requests is also in ⋯, since its row is not there before the first pull request.
- An agent's page, its card in the transcript and its lane in Time and cost take one avatar colour, from the member's id.
- It is always a column beside the thread, never a sheet over it: the chat list folds first, then a newer side pane replaces the older, then the thread gives up width. On a phone it is a full-screen page, and Back leaves one thing at a time: an agent's page, the agents, Details, the chat.
- Reads are gated on their page being shown (`onProcessesShown`, `mcpOpen`), never on the inspector being open.
- A command an agent runs, a monitor's included, has no text anywhere in Details or in what opens from it (Output, the Stop question, Time and cost): it is named by its process (`named-by-process.ts`, user decision), and what an agent does, waits for or ran last is said without it (`withoutCommand` and `whatWithoutCommand` in `agent-standing.ts`, `hidesCommands` on a call's card). A tool's name counts as a command unless it is an identifier: Cursor names a command by the command itself. The transcript, the shelf and the conversation in a call's own window keep the command; the state in that window's header does not.
- A goal being typed is kept per thread (`goal-drafts.ts`), never in the page that draws its field: a look at History must not lose it.
- The plugins' page stays mounted, hidden, so what the reader typed in a plugin's page stays; the timer is the thread's (`ui-plugins.md`).
- History is the thread's one overview; there is no timeline popover. A team's notes count is one figure (`teamNoteCount`), never a list's length.

## Pages and the terminal on the Mac (user decision)

- Changes, a linked file and an artifact are pages over the app's content (`Dialog` with `page` and `fullScreen`), with Back at the left; the title bar and the main menu stay in reach. A press there leaves the page through `use-leave-windows.tsx`, which asks first over typed text.
- The terminal stands at the foot of the open chat's own column, so Details keeps its height, and at the foot of the window on any other page. It is moved whole (`terminal-dock.tsx`): a remount would end every shell.

## Browser pane (`chats/browser/`)

- Tabs and cookies are each thread's own, and the pane holds no state beyond what main reports. On a paired device there is no pane.
- Main draws the page over a placeholder, so every overlay primitive reports while open (`components/browser-occlusion.ts`) and the pane swaps the view for a still. A new overlay that skips this is drawn under the page. The one exception is the pane's own full-screen view (`coversBrowser={false}`).
- It opens by itself only for a tab an agent just opened, once, and when it docks back from its own window.
- The thread keeps a least width beside it unless the window cannot hold both.
- A chat link opens in the pane only while the pane is open, else in the system browser. A link to a local path is a file link (`chats/file-link.ts`, `network-constraints.md` item 3).
- The user's rename or recolour of a tab is kept from every later agent label.

## Looks redundant, is not

- The task list in both the transcript and the inspector (the user wants both). The shelf's Steps, Changes, pull requests, Watching and Agents restate Details on purpose; nothing else does.
- **Agents under a chat** (user decision): an ordinary chat's agents stand under its row, a few lines at most, the last then counting the rest by state with what needs the user first (`chat-row-agents.tsx` over `RunDto.agentRows`). They are rows of their own, never a part of the chat's press; one opens that agent's conversation. Their words are `agentRowStanding`'s. A saved team's run has none. A group that changes its height waits until the list is at rest and leaves what is in view where it was (`components/list-rest.ts`).
- A chat that started agents stays a chat in every word (`isSavedTeamThread`): "Message the agent…", "2 agents", "Delete chat", "Archive this chat?", and its own agent goes by its CLI’s name everywhere: the daemon names it so in the run's team (`shownNameOf`), and the composer finds it by `CHAT_LEAD_ID`.
- The chat-list row itself is two lines (user decision); do not add a third. Every row keeps its state glyph, and only the open row has a bar at its left edge (user decision). Marks stand at the right end of the second line, except a waiting decision: its flag and word are one badge at the start of that line (user decision). Who runs the chat is not on the row. A search hit is drawn from the same row parts (`chats/thread-row-parts.tsx`), never the folder path.
- The ⋯ of a row and of a group stays on a phone beside the long press (`components/use-long-press.ts`), which is only a second way to it.
- One button beside the list's title holds everything that narrows it (`chats/chat-list-menu.tsx`), never a row of filters under the header (user decision). Move up and Move down stand only where the user's own order holds: pinned chats and groups. A pin the list does not show keeps its place when the shown ones are reordered.
- The tail `ResizeObserver` watches the scroller itself as well as its children, because a shrinking viewport fires nothing else.
- The composer shelf holds Steps, Changes, pull requests and, last and only while a monitor runs, Watching, with each monitor's command, time and Stop (user decision: in Details alone nobody found it), and reserves its height. When their words do not fit, the pull request chip drops its words first, then all fold to glyph and figure (`useShelfFit`), then Changes drops its figure, so Watching stays in sight on a phone; glyphs that still do not fit scroll sideways under an edge arrow, which a phone does not have: it swipes, and its fade turns amber while a chip past it needs the user (user decision). What else a chat has is a row of Details, never another chip. The manager's chat adds Chats at work, first, with Permission before it while one stands (user decision), and its Watching counts what its threads watch too.
- What asks for a press now (an agent's buttons, a promised continue, the queue, messages that wait, the plugins' line, an error) stands over the shelf in one block (`composer-lines`), each only while there is one. The whole block leaves while an answer is typed under a phone's keyboard. A long message that leaves it no room there, and a search of the chat, take all of it but the queue's count and Pause (`use-room-over-keyboard.ts`): the queue goes out by itself, so its Pause stays in reach. A phone's shelf leaves while a card that waits stands open (`data-request-open`), unless a monitor runs: Watching is never out of reach. A reading is a counter, a press is an action (`shelfChip`).
- An agent's buttons (`action-chip.tsx`) take that place, never the shelf's row (user decision): one button shows its whole label and wraps rather than cut it, and several are one "N actions" chip whose list has every label whole.

## Do not reintroduce (user decisions)

- Centring the landing view on the window; always-visible controls for an absent axis; the run's folder in the composer (it belongs in the header).
- A list of finished threads above the manager chat's composer: they are the Inbox's.
- A timeline strip on the chat screen or inside `subagent-block.tsx`.
- A second list of the Inbox's cards, a Later pile, a stack that shrinks or pins itself while the list scrolls, an answer sent straight from the list.