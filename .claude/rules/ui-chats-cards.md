---
description: Chats page — agent-drawn cards and their parsers, buttons, proposal cards, text hazards, pictures, recommendations
paths:
  - "apps/ui/src/renderer/chats/*-payload.ts"
  - "apps/ui/src/renderer/chats/action-*"
  - "apps/ui/src/renderer/chats/use-chat-actions*"
  - "apps/ui/src/renderer/chats/command-confirm-dialog*"
  - "apps/ui/src/renderer/chats/agent-start-card*"
  - "apps/ui/src/renderer/chats/agent-resource-card*"
  - "apps/ui/src/renderer/chats/recommendations-*"
  - "apps/ui/src/renderer/chats/transcript-groups*"
  - "apps/ui/src/renderer/chats/geniro-tool*"
  - "apps/ui/src/renderer/chats/chart-block*"
  - "apps/ui/src/renderer/chats/metrics-block*"
  - "apps/ui/src/renderer/chats/comparison-block*"
  - "apps/ui/src/renderer/chats/gallery-block*"
  - "apps/ui/src/renderer/chats/a2ui-*"
  - "apps/ui/src/renderer/chats/use-surface*"
  - "apps/ui/src/renderer/chats/kept-presses*"
  - "apps/ui/src/renderer/chats/waiting-presses*"
  - "apps/ui/src/renderer/chats/local-image-loader*"
  - "apps/ui/src/renderer/chats/local-picture*"
  - "apps/ui/src/renderer/chats/markdown-image*"
  - "apps/ui/src/renderer/chats/picture-sizes*"
  - "apps/ui/src/renderer/chats/workflow-block*"
  - "apps/ui/src/renderer/chats/script-*"
  - "apps/ui/src/renderer/chats/diff-view*"
  - "apps/ui/src/renderer/chats/approval-card*"
  - "apps/ui/src/renderer/chats/plan-card*"
  - "apps/ui/src/renderer/chats/plugin-message-card*"
  - "apps/ui/src/renderer/chats/plugin-proposal-card*"
  - "apps/ui/src/renderer/chats/resource-change-card*"
  - "apps/ui/src/renderer/chats/team-proposal-*"
  - "apps/ui/src/renderer/chats/team-portrait*"
  - "apps/ui/src/renderer/chats/team-change-*"
  - "apps/ui/src/renderer/chats/settled-fold*"
  - "apps/ui/src/renderer/chats/verdict-*"
  - "apps/ui/src/renderer/chats/text-hazard*"
  - "apps/ui/src/renderer/chats/use-one-shot-verdict*"
  - "apps/ui/src/renderer/chats/task-list*"
  - "apps/ui/src/renderer/chats/folder-trust*"
  - "apps/ui/src/renderer/components/stage-graph*"
  - "apps/ui/src/renderer/components/use-near-read*"
  - "apps/ui/src/renderer/components/when-seen*"
  - "apps/ui/src/renderer/components/use-retried-read*"
---
# Chats — cards, artifacts and shells

## Every card

- Each kind has a parser (`*-payload.ts`) that is a twin of the daemon's schema; a row that cannot be parsed falls back to the permission body. `isCardEntry` (`transcript-groups.ts`) is the one predicate over card kinds, never a `'task-list' || …` chain. A new card tool also goes in `GENIRO_TOOL_NAMES`, which the compiler cannot check.
- A fold derived from data takes a press override (`useThreadOverride`); never seed derived open state into `useState`. Only the latest task-list card shows its rows.
- A card that asks approval says what is asked for in its own header wherever it is drawn: the gallery's title row and the dock's thread line stand above that header, never in place of it. Only a question gives its header up to them.
- An answered card starts folded to one plain line saying what came of it, what it was about and when, and under it the note the user typed beside the button (never on a Start card, whose note stands in the chat as the user's own message; user decision; `useSettledFold`, `SettledCardHeader`), whatever the reader pressed while it waited. One answered about pages keeps them in sight, in the same block (user decision); one skipped or closed shows them only once opened. A card in the gallery or the dock never folds. Only a plain permission for a non-geniro tool keeps `AnsweredReceipt`.
- A card that stands across turns (a team proposal, `run_team`, a schedule, a new browser host, a Start card, a relayed thread question) counts as waiting only while no turn streams (`standsAcrossTurns`, twin of the daemon's `PendingApproval.standing`).
- `VerdictFooter` is the one answer footer: Allow / Don’t allow for a permission, Approve / Decline for a proposal, Next or Send answer / Skip for a question, details at its far end. `useOneShotVerdict` is the one verdict-timing contract: a card whose answer the daemon confirmed never offers its buttons again, however late its row is. Saved or not saved is the verdict row's `outcome`, never the agent-bound message. An expired card says why (`ExpiredNote`).
- **Text hazards** (`chats/text-hazards.ts`, on every card that asks approval): bidi or invisible characters gate Approve until acknowledged; the tick resets when the content changes; Deny is never gated. The scan covers every string the card can draw, raw, old side included; the banner names codepoints and never prints the character. Join scanned parts with spaces, never newlines.

## Agent buttons and cards an agent draws

- What is pressable is run state's `actions`, never a fold of the window. A press refused `RUN_BUSY` is retried under the same `clientMessageId`, never through the composer queue. Presses of buttons and cards are held per thread outside every screen (`chats/waiting-presses.ts`), so one goes out when its turn ends whichever thread is open; after a reload or a reconnect a chat's press refused busy goes again only once the daemon says the run is settled (read again when the socket first opens, which hears no status from before), never on what a screen drew before reading its rows (a team announces no turn of its agent, so its press asks on a timer), and a button's standing is read from there, never kept in the component that drew it. A team run presses through the team routes.
- A message button's and a card's press is also kept per tab (`chats/kept-presses.ts`) until the daemon takes or refuses it: after a reload it goes again once under the same id (without the card's `changes`), except one whose answer was lost, which is only said unconfirmed. A card with a hidden field keeps no request at all, so it says it was not sent. A command or a stop press is never kept: only a press runs it.
- A command action opens `CommandConfirmDialog`, one quoted token per argument (`daemon-host-tools-actions.md` → _Command actions_). A stop button lists what it stops before it is pressed.
- `show_ui` (`a2ui-*`): drawn at its `create` row only, read whole from the surface route. Components are this design system's primitives, never `@a2ui/react`; Text strips links, pictures and real HTML tags, never other text between `<` and `>`. Typed values are saved as drafts, an obscured field's never; one refused `UI_SURFACE_CHANGED` is read again and resent without the pointers the agent wrote. Media plays from a `blob:` URL made on Play and revoked on unmount. What became of a press is said on the card's one status line, there from the start (`PressStatus`), and marked inside the button's own padding: a press never changes the card's height, which would move the next button from under the pointer.
- The gallery and pictures load through `LocalImageLoaderContext`; the renderer never fetches one by URL.
- A read a card needs (its form, a picture, a question's page listing) goes through `components/use-retried-read.ts`: it is read again on Retry and once the daemon is back, and "could not be read" is never said as "deleted". The failure is drawn in the loading state's own box (`UnreadPicture`), so nothing around it moves. A sound or a clip the user had asked for is read again too, but plays by itself only after a press (`unasked`), and its player keeps the button's box.
- Nothing heavy is read ahead of the reader: a picture in text, on a screenshot card, a thumbnail, a gallery's tile or a `show_ui` card's picture is asked for only once its place is within one screen's height of the view and not folded away (`components/use-near-read.ts`, `useSeen` with `near`), measured from the box that scrolls (`components/when-seen.ts`; a margin of the page's own ends at the shell's edge), and asked anew for each file. A new kind of picture goes through it, or a long thread costs a paired phone its every byte.
- So a place is known before its picture: a page of rows read to be drawn asks once for the sizes of its local pictures (`pageToDraw` in `chats/picture-sizes.ts`; a page read for anything else is read plain; `POST /v1/chats/:runId/image-sizes` reads headers only) and is laid in when they came or their time ran out.
- A local picture in text or on a screenshot card goes through `chats/local-picture.tsx`: one whose size came with its row stands in its own box from the first frame, never lower than the one line its Retry takes; any other keeps one `PictureFrame` through loading, failure and the picture until the thread is opened again, since a size learnt late would push the text around it. Only a picture drawn lower than half the frame leaves it once it is read, for its own size (user decision), and never one above the text on screen. A file the daemon refused before that frame is one line.
- A picture that opens the viewer (`ZOOMABLE_TRIGGER_CLASS`) takes no drag and no long-press menu on a touch screen (`.picture-opener` in `styles/global.css`): iOS starts either under a resting finger, and the swipe that follows scrolls nothing. The viewer's own picture keeps that menu, the only place a phone saves or copies one.
- A comparison's reason stands under its table on every screen, never in a tooltip (user decision).
- Charts key rows by position, never by series name, and `null` stays a gap. Metrics colour a delta by stated sentiment, never by sign.
- A workflow launch is recognised by a `workflow_info` row, never by tool name.
- The Script card draws each call's own elements inside it; approval requests, actions and calls stay in the flow behind a link line (`SCRIPT_LINK_KINDS`). An error that is a failed call's envelope reads as its reason (`chats/call-error.ts`).

## Recommendations and lessons

- Figures are the daemon's (`teamStats.population`, `measureRecommendationsTextChange`), never folded or added up here. A contradiction cannot be ticked before an option is picked, and a move's two sides tick together: the daemon refuses otherwise.
- A system analysis's card offers Create cards, Implement right away and Keep as report instead of Apply; nothing is preselected in its project dialog.

## Proposal cards

- `run_team`'s start is `AgentStartCard`: one question for the whole group, each agent's whole task behind a press. The agent's own idea offers **Not now**, a start the user asked for **Decline**. It names an account other than the chat's and leaving plan mode, and a queue never holds its Start. One the user wrote past says so (cause `moved-on`), never that it expired. A change of the chat's agents stays `RunChangeCard`.
- `propose_team`: `TeamProposalCard`. A replacement draws only what changes (user decision), an unknown field under its own name and never dropped, a cut value shown as cut; a member's private instructions never whole. A project's own changes are summed up from the card's `overlay.view`, always over the file's whole diff (`overlay.diffText`, folded as Exact file changes): the summary may leave a field or an order out, the card never does. With no view, one that does not read, or a summary that states nothing, the diff stands open alone. `stage-graph-flow.tsx` stays `lazy()` behind `StageGraph`, the only chat-reachable importer of `@xyflow/react` and `elkjs`.
- `save_plugin`: `pluginCardOf` is the twin of the daemon's `pluginCardInput`. The ticks of its agent steps go to the daemon before the answer does, and Approve waits for them (`chats/plugin-steps.tsx`, which Review draws too).
- A plugin's message and its Start card (`chats/plugin-message-card.tsx`) are drawn from a row that holds only ids: the words are read when the card is, never folded into the transcript, a copy or a search. An answer is drawn in the place of the buttons, so a row keeps its height.
- **Trust this folder**: one button wherever the refusal is drawn, only while the refusal is still open (`readOpenRefusals`). The words are the adapter's; the renderer never names the CLI, and a refused row offers no Retry. `WORKED_KINDS` is a twin of the daemon's.
