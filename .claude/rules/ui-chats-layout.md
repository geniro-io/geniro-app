---
description: Chats page — thread UI memory, the thread inspector, browser pane and side panes, what looks redundant but is not, and what not to reintroduce (command center included)
paths:
  - "apps/ui/src/renderer/chats/thread-ui-memory*"
  - "apps/ui/src/renderer/chats/panel-flags*"
  - "apps/ui/src/renderer/chats/agents-panel*"
  - "apps/ui/src/renderer/chats/browser/**"
  - "apps/ui/src/renderer/chats/timeline-tab*"
  - "apps/ui/src/renderer/chats/notes-dialog*"
  - "apps/ui/src/renderer/chats/composer-shelf*"
  - "apps/ui/src/renderer/chats/shelf-*"
  - "apps/ui/src/renderer/chats/waiting-messages-strip*"
  - "apps/ui/src/renderer/chats/plugin-strip*"
  - "apps/ui/src/renderer/chats/thread-inspector*"
  - "apps/ui/src/renderer/chats/chat-list-item*"
  - "apps/ui/src/renderer/chats/subagent-block*"
  - "apps/ui/src/renderer/chats/task-list*"
  - "apps/ui/src/renderer/chats/scroll-follow*"
  - "apps/ui/src/renderer/command-center/**"
  - "apps/ui/src/renderer/components/browser-occlusion*"
  - "apps/ui/src/renderer/components/color-rename-menu*"
---
# Chats — layout, thread UI memory and the command center

A line marked (user decision) is not reopened without asking the user.

## Thread UI memory (`chats/thread-ui-memory.ts`)

- Folds are remembered per thread, keyed by the row they belong to, never by an index. Only a press writes. Which hook to use: `renderer-components.md` → _The one home for…_.
- Not per thread on purpose: the context readout's drill-downs and the builder palette.

## Thread inspector (user decisions)

- The one side panel of a thread: Agents / Timeline / Pull requests / Notes / Plugins, with Pull requests and Plugins only while the thread has one. It never opens by itself, not even on an artifact, and only its own button and what lives only in it open it. Changes, context and processes popups live elsewhere (shelf chip, composer ring, header ⋯ menu). The switch that fixes a thread's pull requests is also in that menu and the phone's Thread actions, since the tab is not there before the first pull request.
- It is always a column beside the thread, never a sheet over it: the chat list folds first, then a newer side pane replaces the older, then the thread gives up width. On a phone it is a full-screen page.
- Reads are gated on their section being shown (`onProcessesShown`, `mcpOpen`), never on the inspector being open.
- The Plugins tab stays mounted, hidden, so what the reader typed in a plugin's page stays; the timer is the thread's (`plugins.md` → _Renderer_).
- The Timeline tab is the thread's one overview; there is no timeline popover. A team's notes count is one figure (`teamNoteCount`), never a list's length.

## Browser pane (`chats/browser/`)

- Tabs and cookies are each thread's own, and the pane holds no state beyond what main reports. On a paired device there is no pane.
- Main draws the page over a placeholder, so every overlay primitive reports while open (`components/browser-occlusion.ts`) and the pane swaps the view for a still. A new overlay that skips this is drawn under the page. The one exception is the pane's own full-screen view (`coversBrowser={false}`).
- It opens by itself only for a tab an agent just opened, once, and when it docks back from its own window.
- The thread is never narrower than 560px beside it unless the window cannot hold both.
- A chat link opens in the pane only while the pane is open, else in the system browser. A link to a local path is a file link (`chats/file-link.ts`, `network-constraints.md` item 3).
- The user's rename or recolour of a tab is kept from every later agent label.

## Looks redundant, is not

- The task list in both the transcript and the inspector (the user wants both). The shelf's Tasks, Sub-agents and Terminals chips restate panel counts on purpose.
- The chat-list row is two lines (owner decision); do not add a third. Every row keeps its state glyph; the attention bar and the open row's bar stand at the left edge and move no content. A search hit is drawn from the same row parts (`chats/thread-row-parts.tsx`), never the folder path.
- The tail `ResizeObserver` watches the scroller itself as well as its children, because a shrinking viewport fires nothing else.
- The composer shelf reserves its height and is one line holding every chip (user decision 2026-12-23, no "N more"): when their words do not fit, the pull request chip drops its words first, so it never folds a neighbour, and only then all fold to glyph and figure (`useShelfFit` sets `data-shelf-compact`; words take `SHELF_LABEL_CLASS`), a folded chip that would act unseen opens its data first (`ShelfFoldable`; Pause excepted), and only glyphs that still do not fit scroll sideways, under an edge arrow (a button that scrolls, over the fade; a phone has none and swipes, its fade washed amber while a chip past it needs the user — user decision 2026-12-23), the Agents chip pinned past them. A new chip has a glyph no other chip shows and an accessible name. Anything thread-produced worth reaching is another chip there, never a new band; the two exceptions are `waiting-messages-strip.tsx` and the plugins' line `plugin-strip.tsx` above the shelf (user decisions; the second 2026-12-26). Every item is one chip look (`shelfChip`): a reading is a counter, a press is an action.

## Do not reintroduce (user decisions)

- Centring the landing view on the window; always-visible controls for an absent axis; the run's folder in the composer (it belongs in the header).
- A list of finished threads above the manager chat's composer: they are the Inbox's.
- A timeline strip on the chat screen, on a command center card or inside `subagent-block.tsx`. The command center's timeline is one page-level panel with no filters.
- A second view of the command center's threads (cards, board, a switch): the page is always the graph.
- Endless canvas motion (looping borders, glows, flowing wires): it kept the GPU busy while threads worked. Only the app's `Spinner` loops.

## Command center: threads

- Every in-page way to a thread goes through `CommandCenter`'s `showThread`; from the manager's window through `showThreadFromWindow`. The one exception (user decision): the graph corner's working-threads tile only points at its thread (`pointAtThread`: filter, pan, flash) and opens a card on a phone alone, with no other way to open one. Only Go to thread, Open in Chats and the off-board toast leave the page. A thread is open in one place only.
- A thread opened on the graph turns its node into one card in its own place, any number at once; the card's chat is `Chats` with `hosted`, behind `memo`. On a phone it fills the pane, one at a time. A thread window (`thread-window.tsx`) is a desktop surface only; Escape closes the windows front first.
- Bands come from `attentionOf` over `threadStateOf` (`ATTENTION_ORDER`): a question is caramel, never blocked; only a failure is crimson. A running thread never moves its card. An order, a pin or a block place the user set by dragging is kept per device until Reset layout.
- Archiving always asks first and offers Undo, through the one `ThreadArchiveContext`; one archive control per card. Undo puts the thread back in its pin slot (`unarchiveChat`'s `pinnedPosition`) and on its place on the map, which this device keeps while Undo is offered, whatever another archive does meanwhile until its own notice replaces it; every other way out of the archive returns it unpinned.
- The manager's window stays mounted while closed. Its button counts unresolved Settings notices; there is no header counter.
- On a phone that window covers the page's `NoticeHost`, so while it is open it draws the notices itself (`CoveringNoticeHost`), at the top, clear of its composer. A new surface that covers the page and raises notices does the same.
- An answer popover holds the thread's cards through the gallery's own `RequestCard`, never a window.

## Command center: the graph

- React Flow laid out by `graph-layout.ts`: the manager on top, one block per project, one wire per block. A project's colour is only a dot, never a frame or a stripe; there is no legend of project colours. Blocks are never React Flow parent nodes: pins, wires and slots are absolute flow coordinates.
- Opening or resizing a card never moves the manager, its own block or any block before it; a pinned block moves only the blocks it would overlap. Each node reports its drawn height (`useReportHeight`), so a card never cuts its head.
- An open card is drawn by `thread-card-layer.tsx`, a sibling of `<ReactFlow>` and never inside a node or the transformed viewport, which would capture fixed overlays. It scales by CSS `zoom`: overlays undo it with `counterZoomStyle`, and scroll arithmetic divides rect differences by `cssZoomOf`.
- Layers are `command-center/layers.ts`: wires under blocks and cards, cards over the corner controls, the manager's window over cards, thread windows on top.
- Every drag or resize runs through `components/use-pointer-gesture.ts`, which ends it on a release the window never saw.
- A wheel gesture is latched to what it started on (`wheel-latch.ts`). The canvas pans without bounds. The view refits on a width change only until the user pans or zooms.
- A phone never drags nodes and draws no wires; its flow pane yields vertical panning through the unlayered `.cc-touch-scroll` (a Tailwind utility cannot beat xyflow's own).
- Nodes need `onNodeClick`, or React Flow sets `pointer-events: none` on them.
- While the page is hidden `GraphView` keeps the last real size, so nothing re-reads on return; on a phone the graph is held while the manager's window covers it. Board announces are gathered (`BOARD_CHANGES_GATHER_MS`), and unchanged cards keep their objects.

## Command center: the Inbox

- A gallery of one card at a time (`attention-gallery.tsx`), never a sidebar list, a swipe deck, a Later pile or an Undo. No `touch-action` on the track or a card: it kills the tablet swipe. Moving never changes a card.
- Cards come from `use-attention-cards.ts` over sources the page already reads, questions and approvals first, and are drawn by the manager chat's own components. Kinds, icons and hues come from the one map `attention-kinds.ts`; its button counts every card.
- Needs decision is read from `needsYou`, never inferred from text. Action order is one everywhere (`inboxActionsOf`); on a phone secondary presses wait in ⋯ and every press is 44px tall.
- A Reply that did not go out is held on this device and survives a reload (`unsent-replies.ts`: reason, id, text, pictures within a size budget). While one is listed or on its way, the thread's box reads and writes that record alone, words and pictures together; the stored draft holds only what was never sent, and takes the words back on Dismiss. One cut off mid-send by a reload reads as not confirmed and goes again under its id. Whatever storage has no room for is named in the card, and no listed reply is ever evicted. Its thread is listed as Not sent (`unsent-reply`) while no finished or failed card holds it, until the Reply lands or Dismiss, which forgets the reason alone; emptying the field never removes the card.
- Each tab writes only its own records (`tab-records.ts`), so two tabs never overwrite each other's; another's record goes only while it still holds a version sent or dismissed here (same message id, words and pictures, or what was reworded from it), or with its thread, so an unsent edit made elsewhere stays. A thread deleted unheard is forgotten (Reply and draft) once a load or reconnect reads it as gone; an archived or unreadable one is kept.
