---
description: Chats page — the transcript window, opening a thread, how far it was read, new messages and scrolling, a team run's own flow, anchors and run state, jumps, skipped rows
paths:
  - "apps/ui/src/renderer/chats/arrival-marks*"
  - "apps/ui/src/renderer/chats/durable-transcript*"
  - "apps/ui/src/renderer/chats/history-anchors*"
  - "apps/ui/src/renderer/chats/jump-*"
  - "apps/ui/src/renderer/chats/keep-unchanged*"
  - "apps/ui/src/renderer/chats/late-result-divider*"
  - "apps/ui/src/renderer/chats/live-*"
  - "apps/ui/src/renderer/chats/new-messages-divider*"
  - "apps/ui/src/renderer/chats/offscreen-rows*"
  - "apps/ui/src/renderer/chats/older-messages-control*"
  - "apps/ui/src/renderer/chats/quiet-*"
  - "apps/ui/src/renderer/chats/read-*"
  - "apps/ui/src/renderer/chats/reading-*"
  - "apps/ui/src/renderer/chats/row-blocks*"
  - "apps/ui/src/renderer/chats/run-cache*"
  - "apps/ui/src/renderer/chats/run-state-readouts*"
  - "apps/ui/src/renderer/chats/run-status-row*"
  - "apps/ui/src/renderer/chats/scroll-follow*"
  - "apps/ui/src/renderer/chats/steady-transcript*"
  - "apps/ui/src/renderer/chats/transcript-*"
  - "apps/ui/src/renderer/chats/turn-block*"
  - "apps/ui/src/renderer/chats/use-chat-run*"
  - "apps/ui/src/renderer/chats/use-delegate-pages*"
  - "apps/ui/src/renderer/chats/use-follow-tail*"
  - "apps/ui/src/renderer/chats/use-landing-clear*"
  - "apps/ui/src/renderer/chats/use-live-anchor-asks*"
  - "apps/ui/src/renderer/chats/use-new-messages-line*"
  - "apps/ui/src/renderer/chats/use-run-state*"
  - "apps/ui/src/renderer/chats/use-run-stream*"
  - "apps/ui/src/renderer/chats/use-transcript-jump*"
  - "apps/ui/src/renderer/chats/use-when-drawn*"
  - "apps/ui/src/renderer/chats/work-runs*"
  - "apps/ui/src/renderer/chats/screen/thread-transcript*"
  - "apps/ui/src/renderer/chats/screen/thread-pane*"
  - "apps/ui/src/renderer/chats/screen/use-open-run*"
  - "apps/ui/src/renderer/chats/screen/use-reader-place*"
  - "apps/ui/src/renderer/chats/screen/use-thread-opening*"
  - "apps/ui/src/renderer/chats/screen/use-thread-loaders*"
  - "apps/ui/src/renderer/chats/screen/use-transcript-*"
  - "apps/ui/src/renderer/chats/screen/use-window-fill*"
  - "apps/ui/src/renderer/chats/waiting-conversation*"
  - "apps/ui/src/renderer/remote/install-remote-bridge*"
  - "apps/ui/src/renderer/thread-read-batching*"
---
# Chats — the transcript

## The transcript is a window

- A window that grew is cut back by reading the newest page again, never by trimming rows on the client.
- Every path that stands another window at the tail (a jump, Latest, reading on, a renewal) calls `standAtTail`, which gives it a cursor of its own.
- The Latest pill floats over the rows, on a phone too, with no band or fill drawn behind it (user decision).
- A value the transcript's rows read through a context keeps its identity while its content is unchanged (`keepUnchanged`): a new object redraws every card.
- Rows read back together join through `ingestAll`, never `ingest` per row, which copies the list each time.

## Opening a thread

- On a phone no state of an opening chat is blank, the manager's chat included: its header, grey rows and "Loading conversation…" stand until it is drawn.
- A read the first frame of a thread waits for goes out in the press itself, ahead of the room join and every other read (`readPageAhead`, `readStateAhead`, `readTeamAhead`). The gateway's browser sends six requests at a time, so one of them left behind keeps the whole frame waiting. A bridge call the Mac answers by running other programs takes seconds, so `detectClis` and the `background` reads of `getPullRequestsByRef` each hold one of the six (`invokeInTurn`); a read a person waits on is never marked `background`.

## New messages and scrolling (user decision)

- A row is new only if it came while the reader was away from THIS thread on screen: past the run's read position at an opening, or since they left it and before they were back, never because it came while they looked. A new row kind that `TranscriptItem` draws as nothing, or that has nothing new to show in the feed, is named in `isNewToReader` or `quietRowIds`, or the line stands at the very end over nothing.
- **Unread from above the newest page** (user decision): the opening shows half a page either side of the read position and lands on the line, so nothing in between is passed over unseen.
- Only an OPENING lands on the `New messages` line. Coming back moves nothing: the reader is exactly where they were, and nothing scrolls the transcript while they are away (`shownRef`). iOS gives a transcript that was hidden a wrong scroll back, so a return sets its place again.
- The line is never a scroll target nor an anchor. A line that goes takes its room with it, never leaving a blank (user decision).
- A line that stands never moves for a row that comes under the reader's eyes, and stays while the thread is open, though every row under it is read (user decision): scrolling to the end or Latest never takes it away. It goes when they send a message, when another device read past it, or, once the thread was read to its end, on the next opening or return to it.

## A team run's window is its OWN flow

- Every page read passes `conversation=root`.
- A reader about a call's turns, cards, shells or pages reads `transcriptRows`, never `items` alone.
- A member's block holds its own turn end, milestones and cards: one frame, one avatar, one set of figures per turn (user decision). A call stays a card of its own.

## Anchors and run state

- Never rebuild a call heuristically from its later rows: it draws ghost cards.
- A late script result that opened a turn is a thin divider (user decision).

## Quiet work

- `foldsHolding` opens for a jump the same folds `work-runs.ts` makes: a change to how a stretch of work is split is made in both.

## Jumps (`use-transcript-jump.ts`, DOM contract `jump-target.ts`)

- Every row a jump can land on carries its seq and a page-unique `data-jump-key`, and the mark is matched on the key, never the seq.

## Drawing many rows

- A row far from the view is skipped at the height it was drawn with: never estimate one, the reader would drift. Each skip ends a fling on the card docked beside the transcript on iOS, unless the transcript is a layer of its own (`will-change-transform`). A box that scrolls transcript rows and can hold many calls `skipOffscreenRows` once. Each box read inside a skipped row or block lays it out, so where a row stands is read off `placedBoxOf`.
