---
description: Chats page — the transcript window, how far a thread was read, new messages and scrolling, a team run's own flow, anchors and run state, jumps, and the one home of each concern
paths:
  - "apps/ui/src/renderer/chats/**"
  - "apps/ui/src/renderer/run-settings*"
---
# Chats

## The transcript is a window

- A chat opens on its newest page (`Settings.historyPageSize`, capped at `REMOTE_HISTORY_PAGE` through the gateway) and pages older through `beforeSeq`. Anything that describes the whole thread, a call or an agent comes from the daemon (`daemon-stats.md` → _Whole-history figures_): run state, spend, worked time, tool counts, timeline, artifacts, task lists, shells, delegates, node liveness. The turn in flight is added on top (`withLiveCost`, `openTurns`).
- A window is cut back by reading the newest page again (`renewWindow` → `replaceWindow`, one commit), never by trimming rows on the client. A reader who scrolled up is never swapped under.
- What a thread missed is read in ONE request, never a probe followed by a second read (`readMissedRows`, `overflow=newest`): every row past the cursor, or the newest page when more than a page came. A follower gets that page swapped in; a reader who scrolled up keeps their rows and reads on below them (`takeMissedPage`).
- The cursor belongs to the window it was taken from. Every path that stands another window at the tail (a jump, Latest, reading on, a renewal) calls `standAtTail`, which gives it a cursor of its own; an answer read for an older cursor changes no rows, and the replay reads again from the new one.
- The run's own rows and deltas are drawn as they come; what callees write is drawn together every `CALLEE_REDRAW_MS` in a transition, rows and deltas in one commit. A value the rows read keeps its identity while its content is unchanged (`keepUnchanged`, `useSteadyResolver`, `useCalleeReadings`): a new object in a context redraws every card.
- The replay reads from the gap (`gapAfterRef`), which survives a second drop and a failed read; only the newest replay applies. Rows read back together join through `ingestAll`, never `ingest` per row, which copies the list each time.
- A window that may lack the newest rows says so, with Retry, only in the one floating pill shared with Latest (`jump-to-latest.tsx`), hung from a zero-height row so it never resizes the transcript. Latest gives way to the start of a row a jump landed on while a docked card leaves no room for both (`use-landing-clear.ts`), and is not offered at all over a strip too short to hold it, where it would lie on the chat's header. On a phone too the pill floats over the rows, with no band or fill drawn behind it (user decision 2027-01-01).

## Opening a thread

- On a phone no state of an opening chat is blank: its header, grey rows and "Loading conversation…" stand until it is drawn (`waiting-conversation.tsx`), the manager's chat included.
- It draws in ONE frame: "Loading conversation…" until the page, run state, a team's own copy, node readings, the newest rows' `show_ui` cards and the groups of chats it started have answered (`threadOpening`), once per open. The page brings the sizes of its pictures, never the pictures (`ui-chats-cards.md` → _Agent buttons and cards an agent draws_). It lands on the tail in a layout effect.
- A thread opened afresh asks for everything its first frame waits for in the press itself, ahead of the room join and every other read: the page and run state (`readPageAhead`, `readStateAhead`), and on a team run its own copy and its members' readings (`readTeamAhead`). The gateway's browser sends six requests at a time, so one of them left behind keeps the whole frame waiting. A bridge call the Mac answers by running other programs takes seconds, so `detectClis` and the `background` reads of `getPullRequestsByRef` each hold one of the six (`invokeInTurn` in `remote/install-remote-bridge.ts`); a read a person waits on is never marked `background`. A run no listing has named yet reads after the join.
- Rows written before the join answered come through a replay from the page's `throughSeq`, the run's newest seq just before the page was read: never from the newest row held, which a live row may have moved past them, nor from a team page's own last row, which has every callee's row after it. That replay also takes the queue's one drain decision, has the members read again when a turn ended meanwhile, and its "Loading newest…" stays unsaid for `QUIET_CATCH_UP_MS`.
- The whole-run reads start once the room join has settled and re-read only on rows that ARRIVE after it (`chats/arrival-marks.ts`), never on a fold of the window.

## How far a thread was read

- The daemon holds ONE read position per run for every device, `Run.lastReadRootSeq`: the newest row of the run's own flow the reader saw, null until a device reports one. It only moves forward, in one conditional update (`RunDao.advanceReadSeq`) clamped to the run's newest row. It moves no `updatedAt`, never touches `seenAt` (the sidebar's unread mark), and reaches clients on `run_status` from the gateway-only stream (`AgentEventBus.announceRead`), so the daemon's own status subscribers never see it.
- A window reports the thread's newest row while the reader is at its tail, else the newest of the run's OWN rows whose top is above the scroller's bottom (`lastSeqOnScreen`): never the live row, nor a member's row inside an earlier card.
- It measures as the reader follows the tail, once a scroll settles or the reader leaves before it does, at a landing on the line, when the window gets focus, at every press and every key that types nothing (what is in sight as the reader leaves), and once a press, a key or a wheel settles, which may have uncovered the chat or panned it into sight.
- It reports only while the screen is shown, the page visible, the window focused (`isWindowWatched`) and the transcript in sight (`isUncovered`, `chats/reading-surface.ts`: its middle and its foot hit this chat, not another window, a dialog, a phone sheet or the edge of the canvas), and never while the thread is still opening or a catch-up is under way or has failed, since rows may be missing in between. This holds alike for Chats, the manager's chat, a thread window, a card on the canvas and the phone: no host passes anything for it.
- `chats/read-reports.ts` sends the first report at once, then at most one a second, and the rest when the thread is left or the page hidden. A failed one is sent again on the next leave or reconnect.
- An opening starts "new" at the position as it found it, or as the listing first gives it when the opening came before the listing named the run. Within the opening it only moves forward (`laterReadFrom`).
- The mark an older build left on this device (`geniro.readMark.<runId>`) is read only for a run the daemon has no position for, moved past what another device had opened (`newFromOf`). Nothing writes it any more.

## New messages and scrolling (user decision 2026-12-19)

- A row is new only if it came while the reader was away from THIS thread on screen: past the run's read position at an opening, or since they left it and before they were back, never because it came while they looked. The reader's own message, a compaction's rows and rows that only record what became of a turn, a member, a card or a message are never news (`isNewToReader`). Nor is a row with nothing new to show in the feed (`quietRowIds`): drawn in the dock or on another row, hidden once its card is settled, or a question the reader answered. A row `TranscriptItem` draws as nothing belongs to one of the two, or the line stands at the very end over nothing. A thread no device has read opens on the tail with no line.
- **Another device read further**: "new" moves past it at once, however late the news lands. Once nothing is new the line goes; a line taken from above the view to a place in it is drawn there without room of its own (`NewMessagesMarks.flat`), so no row on screen moves.
- **Unread from above the newest page** (user decision 2026-12-22): the opening shows half a page either side of the read position (`readUnreadStart`) and lands on the line, so nothing in between is passed over unseen.
  - It is the window a jump leaves (`awayFromTail`): live rows are not appended, no "Loading newest" pill shows, Latest reads the newest page, and scrolling down reads on until the end, where live rows resume. The page below lands under a reader who stays where they are (`readOn`), and the end of such a window is not the thread's, so the line stays there.
  - A Retry of an open that failed does the same. When the rows around the position do not load, the open fails; it never opens at its end as read.
  - The newest page is shown after all when it holds the reader's own message, which reads everything before it. A run known only by an older build's mark, and a reconnect of a thread already open, still go to the newest page.
- An open that failed with no kept window shows Retry over the composer (`open-retry`), which opens the thread from the start, as a reconnect does (`firstOpenFailedRef`). Until an open succeeds the thread counts as still opening (`openUnfinished`): a live row that lands there is not reported read and moves no line.
- Only an OPENING lands on the `New messages` line. Coming back moves nothing: the reader is exactly where they were, and nothing scrolls the transcript while they are away (`shownRef`). iOS gives a transcript that was hidden a wrong scroll back, so a return puts it where it last stood (`leftHiddenRef`), or at the end for a reader who left it there when no row came since.
- A reader whom any row that came meanwhile left above the tail no longer follows it (2026-12-20).
- Whenever the line appears or goes, the text under the reader stays where it was (`chats/reading-anchor.ts`); the line is never a scroll target nor an anchor. A line that goes takes its room with it, never leaving a blank (user decision 2026-12-30).
- A line that stands never moves for a row that comes under the reader's eyes, and stays while the thread is open, though every row under it is read (user decision 2026-12-30): scrolling to the end or Latest never takes it away. It goes when they send a message, when another device read past it, or, once the thread was read to its end, on the next opening or return to it.
- A landing holds the line in place while the opening's rows are still being read and laid out (`use-new-messages-line.ts`: bounded by data, never by a timer); the reader's own touch, wheel, press or key, a jump, leaving, or "new" moving past the line (read, or answered, on another device) lets it go at once, and the reader stays where they are. It stays armed through a failed or offline catch-up, so what a Retry reads still lands.

## A team run's window is its OWN flow

- Every page read passes `conversation=root`. A row whose `inCall` is a call id never joins `items`: `append` splits it into `callRows`. An opened call reads its own conversation (`CallConversationPager`).
- A reader about a call's turns, cards, shells or pages reads `transcriptRows`, never `items` alone.
- A member's block holds its own turn end, milestones and cards: one frame, one avatar, one set of figures per turn (user decision). A call stays a card of its own. A block that would hold only one-line events (memory, knowledge, a flag) has no frame: each line names the member (`RowAuthorContext`).

## Anchors and run state

- Anchors are kept apart from `items`, laid in only where the transcript is folded, never drawn as rows. Whatever replaces them calls `forget`. Live rows ask through `use-live-anchor-asks.ts`.
- Never rebuild a call heuristically from its later rows: it draws ghost cards. A call row whose card is not in the fold is drawn nowhere (`isUnplacedCallRow`); only `UNCLAIMABLE_KINDS` stay in the flow.
- `useRunState` has one read out at a time and re-reads on a structural row or a status announce, never on an activity phrase. The daemon decides what has ENDED: a shell, delegate or call that began at or before the read's `throughSeq` and that the read says is over, is over (`durable-transcript.ts`); a later one is the window's to judge.
- A late script result that only joined a running turn is never drawn; one that opened a turn is a thin divider (user decision 2026-12-18; `late-result-divider.tsx`), and it counts as the turn resuming.
- A daemon `info` notice with a `caption` is one quiet line; text the CLI wrote is never captioned.

## Quiet work

- A stretch of work (tool calls and the thinking between them) is one fold with one line, keyed by its first call (`work-runs.ts`). A message, a card, a call or a call that draws its own element ends it; `foldsHolding` opens the same folds for a jump, so a change to the split is made in both.

## Jumps (`use-transcript-jump.ts`, DOM contract `jump-target.ts`)

- Every row a jump can land on carries its seq and a page-unique `data-jump-key`; the mark is matched on the key, never the seq.
- The folds a row stands in are found from the transcript's STRUCTURE (`jump-folds.ts`), never from seq ranges: interleaved delegates span each other's seqs. A row inside a call opens that call's conversation dialog.

## One home for each concern

- Every box that scrolls transcript rows takes `TRANSCRIPT_SCROLL_CLASS`. A row inside it must give way (`min-w-0`, `truncate`), never `shrink-0` text an agent wrote. A path is cut from its start (`PathText`); a command is only cut at its end.
- The live plane is a store (`live-text-store.ts`): a delta redraws its row (`useFreshLiveItem`), never the screen. A call card is rebuilt only when a row of its own call changed.
- The composer text is a store (`composer-text.ts`), never state on `Chats`: typing must not re-render the screen.
- A conversation drawn elsewhere (the manager dock, a thread card's chat) is `Chats` with `hosted` (`chats/hosted-thread.ts`). Never write a second chat surface; what it needs comes through `HostedThread`. The one exception is `call-conversation-dialog.tsx`, whose scope is a call.
- Run-row fields from `run_status` are read by `run-status-row.ts`. The queue persists per surface (`queued-message-store.ts`, `HostedThread.queueScope`), and its composer's drafts and send ids outlive the surface's own instance (`composer-memory.ts`); a reload reads them back from the draft store it is built on.
- `joinRun` / `leaveRun` live in `use-chat-run.ts`; `DaemonClient` counts joins per run. A hosted screen ignores every other run's announce; the main screen applies one as a transition.
- `Chats` stays mounted across nav switches: read settings at the moment a run is created (`currentRunSettings()`, the one reader; main's starts use the same `runSettingsOf`), never from cached state.
- The transcript's entries and a turn's rows are drawn in blocks of 32 (`TranscriptBlocks`), never as thousands of children of one flex column: a word written at the end would lay every one of them out again. A row never changes its block while it is shown, or React draws it from scratch. A block takes its gap with it, so rows stand where one column would put them; code that wants the transcript's rows reads through the blocks, never `scroller.children`.
- Every row stays in the page, but the browser neither lays out nor paints one more than three views away (`skipOffscreenRows`, `offscreen-rows.ts`). A block that far away is skipped as one and lets go of its rows, since the browser watches every `content-visibility: auto` element on every frame; in a block that reaches nearer, a leaf row is held at the exact height it was drawn with, drawn again before a scroll can show it, and measured again when its content, the width or a font changes. Never estimate a height: the reader would drift. A box that scrolls transcript rows and can hold many calls it once. Code that measures elements all over the page passes over what is not drawn first (`checkVisibility({ contentVisibilityAuto: true })`): each box read inside a skipped row or block lays it out, so where a row stands is read off `placedBoxOf`.