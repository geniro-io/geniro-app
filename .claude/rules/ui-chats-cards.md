---
description: Chats page — agent-drawn cards and their parsers, buttons, approval and proposal cards, text hazards, artifacts and sharing, shells
paths:
  - "apps/ui/src/renderer/chats/*-payload.ts"
  - "apps/ui/src/renderer/chats/action-*"
  - "apps/ui/src/renderer/chats/use-chat-actions*"
  - "apps/ui/src/renderer/chats/command-confirm-dialog*"
  - "apps/ui/src/renderer/chats/agent-start-card*"
  - "apps/ui/src/renderer/chats/recommendations-*"
  - "apps/ui/src/renderer/chats/transcript-groups*"
  - "apps/ui/src/renderer/chats/geniro-tool*"
  - "apps/ui/src/renderer/chats/chart-block*"
  - "apps/ui/src/renderer/chats/metrics-block*"
  - "apps/ui/src/renderer/chats/comparison-block*"
  - "apps/ui/src/renderer/chats/gallery-block*"
  - "apps/ui/src/renderer/chats/a2ui-*"
  - "apps/ui/src/renderer/chats/use-surface*"
  - "apps/ui/src/renderer/chats/waiting-presses*"
  - "apps/ui/src/renderer/chats/local-image-loader*"
  - "apps/ui/src/renderer/chats/picture-sizes*"
  - "apps/ui/src/renderer/chats/workflow-block*"
  - "apps/ui/src/renderer/chats/diff-view*"
  - "apps/ui/src/renderer/chats/approval-card*"
  - "apps/ui/src/renderer/chats/question-draft*"
  - "apps/ui/src/renderer/chats/answer-block*"
  - "apps/ui/src/renderer/chats/closed-answer*"
  - "apps/ui/src/renderer/chats/plan-card*"
  - "apps/ui/src/renderer/chats/agent-event-*"
  - "apps/ui/src/renderer/chats/call-answers*"
  - "apps/ui/src/renderer/chats/thread-event-card*"
  - "apps/ui/src/renderer/chats/thread-question-card*"
  - "apps/ui/src/renderer/chats/team-proposal-card*"
  - "apps/ui/src/renderer/chats/team-proposal-changes*"
  - "apps/ui/src/renderer/chats/team-portrait*"
  - "apps/ui/src/renderer/chats/team-change-chips*"
  - "apps/ui/src/renderer/chats/team-change-list*"
  - "apps/ui/src/renderer/chats/settled-fold*"
  - "apps/ui/src/renderer/chats/verdict-note*"
  - "apps/ui/src/renderer/chats/text-hazard*"
  - "apps/ui/src/renderer/chats/use-one-shot-verdict*"
  - "apps/ui/src/renderer/chats/use-question-answers*"
  - "apps/ui/src/renderer/chats/answer-refusal*"
  - "apps/ui/src/renderer/chats/task-list*"
  - "apps/ui/src/renderer/chats/artifact-*"
  - "apps/ui/src/renderer/chats/published-artifact*"
  - "apps/ui/src/renderer/chats/use-artifact-sharing*"
  - "apps/ui/src/renderer/chats/use-run-artifacts*"
  - "apps/ui/src/renderer/chats/shell-*"
  - "apps/ui/src/renderer/components/stage-graph*"
  - "apps/ui/src/renderer/components/sign-in-action*"
  - "apps/ui/src/renderer/chats/screen/use-request-card*"
  - "apps/ui/src/renderer/chats/screen/use-approval-answers*"
---
# Chats — cards, artifacts and shells

## Every card

- Each kind has a parser (`*-payload.ts`) that is a twin of the daemon's schema; a row that cannot be parsed falls back to the permission body. `isCardEntry` (`transcript-groups.ts`) is the one predicate over card kinds, never a `'task-list' || …` chain. A new card tool also goes in `GENIRO_TOOL_NAMES`, which the compiler cannot check.
- A fold derived from data takes a press override (`useThreadOverride`); never seed derived open state into `useState`. Only the latest task-list card shows its rows.
- A card that asks approval says what is asked for in its own header wherever it is drawn: the gallery's title row and the dock's thread line stand above that header, never in place of it. Only a question gives its header up to them.
- An answered card starts folded to one plain line, no block of its own, saying what came of it, what it was about and when, and under it the note the user typed beside the button, cut to one line (`noteLine`; never on a Start card, whose note stands in the chat as the user's own message; user decision 2026-12-03; `useSettledFold`, `SettledCardHeader`, `SETTLED_LINE_CARD_CLASS`), with no sender frame in a team's chat, whatever the reader pressed while it waited. One answered about pages keeps them in sight: the line and its pages share one block, never a page loose under the line (user, 2026-12-30); one skipped or closed shows them only once opened. A pending card is unchanged, and a card in the gallery or the dock never folds. Only a plain permission for a non-geniro tool keeps `AnsweredReceipt`.
- A card that stands across turns (a team proposal, `run_team`, a schedule, a new browser host, a Start card, a relayed thread question) counts as waiting only while no turn streams (`standsAcrossTurns`, twin of the daemon's `PendingApproval.standing`).
- `VerdictFooter` is the one answer footer: Allow / Don’t allow for a permission, Approve / Decline for a proposal, Next or Send answer / Skip for a question, details at its far end. `useOneShotVerdict` is the one verdict-timing contract: a card whose answer the daemon confirmed never offers its buttons again, however late its row is. Saved or not saved is the verdict row's `outcome`, never the agent-bound message. An expired card says why (`ExpiredNote`).
- **Text hazards** (`chats/text-hazards.ts`, on every card that asks approval): bidi or invisible characters gate Approve until acknowledged; the tick resets when the content changes; Deny is never gated. The scan covers every string the card can draw, raw, old side included; the banner names codepoints and never prints the character. Join scanned parts with spaces, never newlines.

## The dock above the composer (user decisions)

- The message box never leaves the chat for a card (user decision 2026-12-29, which ends "one field on screen at a time"): a card that waits stands open above it with an answer field of its own, in the manager's chat too, and one that arrives takes neither the box's place, its text nor its caret. Its arrival never changes the box's `look`, which would mount the field anew. The one exception is an answer typed under a phone's keyboard (below). The card folds to a line by its own button, on a phone also by a pull down on a card that stands at its top (user decision 2026-12-30; `use-pull-to-fold.ts`, passive listeners only, so the card’s own scroll never waits for it), and pressing the line brings it back with all it held.
- `PinnedRequests` holds every card that waits on the user: each open question and approval, the run's newest unapplied recommendations card, each lessons card with an unsettled lesson. Never a `show_ui` form, an agent's button, an artifact page or a notice card.
- **The manager's chat** (user decisions 2026-12-31 and 2027-01-01): every card that waits stands open by itself, those of other chats whatever they ask too, one on screen at a time, in one `PinnedRequests`, never two docks. Its own card comes first and the others wait under it in one line that counts them; pressed, they swap. A fold is the user's: it is kept for each request it put away (`useManagerDock`), so neither an update nor an answer opens them again, and a new request opens on its own card. A card of another chat that arrives while one is open takes no place of it. The Manager's own that arrives over one of theirs does (`useOwnCardFirst`), with what was typed kept; while the user types in the open card or handles it, it waits until they leave it alone or answer it. Every card opens at its start. The card of a chat the manager started stands in that chat's row in the feed while the line is folded and in the dock while it is open, never in both; while its answer is on the way it stays where it was pressed. On a phone the row's field is a button that types in the dock, focused in the press itself.
- An answer refused because its question had closed stays docked but waits on nothing (`DockCard.notSent`): the header counts it apart ("Waiting on you · 1 question · 1 not sent", alone "Not sent · 1 answer"), its step says the answer was not sent, and an open card is shown before it. The Inbox lists it as its own kind (`unsent`), never as a question.
- The run's sign-ins card stands first and never counts as Needs you; it appears only once this opening's run state is read. Only questions and approvals make a thread Needs you: a docked analysis or lessons card never does, and the open chat's header, its row in the list and the Command Center say the same of the chat.
- Asking what a run needs signed in never starts a CLI or an MCP server: a CLI's servers are judged per account from their last folderless listing, because a listing in the run's folder would launch them (`NeededSignInsService`). A failed turn's sign-in is for the account that turn ran on (`sign-in-resolver.ts`); where several could be it there is no button, since a pick could sign the wrong one in.
- Cards come from the window and `RunStateDto.waitingCards`, so one above the loaded page pins too. Its slot in the feed draws nothing but the place a jump lands on (`DockedRowAnchor`), never a second live card.
- Several cards are one frame with ‹ 1 of 2 › in the shown card's own head, never tabs. The dock is as tall as its cards and scrolls beyond what the chat leaves; its action row sticks to its foot (`TranscriptCardFooter`). In a short chat a long draft gives way first (`useDraftRoom`); a line of the transcript stays, and the messages above a question never take an option it would otherwise show (`chats/question-context-room.ts`), whose measuring leaves the transcript where it was. The pages a question was asked about never leave its card, however tall the question: the card scrolls.
- On a phone the arrows leave a word or two beside them, so a relayed question's chat name stands whole on the first line or whole under it (`data-steps` on the dock's cards, `NAME_UNDER_STEPS`); a card alone in the dock folds its name beside the fold button.
- Under a phone's keyboard what is typed in keeps the room (user decision 2026-12-27; `useDockTyping`), from the moment the keyboard has its room until it is away. Any field of the chat other than the dock's own, a card's Reply box included, counts as a message. An answer: the chat's header stays, the message box and the dock's controls leave, the answer field stands on the action row and the question scrolls above it; the card scrolls once, as the keyboard opens, and never while typing. A message: the dock shows as its one line, the stored fold untouched.
- A card's box counts its stuck action row out of its scroll area on a touch screen while a field in it is typed in (`useKeepFieldInView`), or the browser leaves the caret under the buttons.

## Questions

- A card is drawn from the row's `questions`, never from a CLI's tool name. `secret` masks the field.
- What the user picked, typed or pasted is a draft kept per device (`useQuestionDraft`), keyed by the thread and the questions' content, never the request id and never `useState`. Only a verdict on a request the draft was shown for clears it, never an expiry, and never an answer changed since its press. A card holding a `secret` question stays in memory and never reaches `localStorage`.
- A press made while a pasted picture is still being read waits for it (`useHeldSend`), and sends nothing when the reading failed.
- A worded answer to a question, and any answer with pictures, goes out in one request (`useQuestionAnswers` → `answerWithImages`, `images` empty without any), sent again while its reply is lost, never as a socket verdict (a dead socket loses it) and never as a verdict plus a message (a message ahead of its verdict closes the question). Its card stays, with the text, the pictures and the refusal, until the daemon has it. A verdict recorded elsewhere ends a refused answer that holds no pictures, unless the user changed it after a press whose reply was lost and the verdict is not that change (`holdsChangedAnswer`): then it stays on its card as a closed question's, to be sent as a message on a press.
- Allow, Don’t allow, a permission's option and Skip go in a request too (`sendVerdict` → `sendCardVerdict`), one per press: never repeated by itself, unlike a worded answer, or it could reach the agent after the user changed their mind. The daemon takes the first answer to a card, the same one repeated is taken once, and a different one is refused `QUESTION_CLOSED`. Never a socket emit: Socket.IO keeps what is emitted while down and sends it on the reconnect, ahead of a later press, so a Deny could arrive after an Allow the user took back. Only a settings card's Apply is a socket verdict, since its report returns on that socket; `DaemonClient.sendVerdict` refuses it while the socket is down.
- Every card body draws its refusal through `AnswerRefusalNote` and its closed foot through `ExpiredFoot` (`chats/answer-refusal.tsx`).
- A closed question's card offers what its draft still holds as an ordinary message (`ClosedAnswer`), quoting each question: through the run's own queue, or `deliverToThread` for another thread's card, always `waitForAnswer` so it closes no newer question. Its message id is made from the request and the content, so one answer goes once whatever window sends it; the same questions asked again take the draft along. A card with a `secret` question never offers it.
- Pages: only what the agent passed in `artifacts` is drawn, only for `ask_user_question`, inside the card that asked. A page's key is read from the run's artifact listing at draw time, never stored.
- A thread's request relayed to the manager (`thread_question`) draws the thread's own `ApprovalCard` inside `ThreadQuestionCard`, never a second card body. A picture sent with the answer goes to the thread, never into a manager turn; one taken from the manager's composer moves onto the card's held answer when the question turns out closed (`addToHeldAnswer`), so Send as a message carries it. Its context messages are read through one reader, only once Show messages, an icon in the card's head, is pressed (`QuestionContextFold`); messages opened there keep a readable height and the card scrolls. Settled, it is two lines on a ground of its own: the chat's name with what came of it, then the question or the answer, then a note typed beside a button (`ThreadReceipt`, user decision 2026-12-30, the one exception to the plain line above); never the chat's handle, faces or labels. One closed with no answer keeps an answer that was never sent, with Send as a message, in sight while folded.

## Agent buttons and cards an agent draws

- What is pressable is run state's `actions`, never a fold of the window. A press refused `RUN_BUSY` is retried under the same `clientMessageId`, never through the composer queue. Presses of buttons and cards are held per thread outside every screen (`chats/waiting-presses.ts`), so one goes out when its turn ends whichever thread is open; after a reload or a reconnect a chat's press refused busy goes again only once the daemon says the run is settled (read again when the socket first opens, which hears no status from before), never on what a screen drew before reading its rows (a team announces no turn of its agent, so its press asks on a timer), and a button's standing is read from there, never kept in the component that drew it. A team run presses through the team routes.
- A message button's and a card's press is also kept per tab (`chats/kept-presses.ts`) until the daemon takes or refuses it: after a reload it goes again once under the same id (without the card's `changes`), except one whose answer was lost, which is only said unconfirmed. A card with a hidden field keeps no request at all, so it says it was not sent. A command or a stop press is never kept: only a press runs it.
- A command action opens `CommandConfirmDialog`, one quoted token per argument (`daemon-host-tools-actions.md` → _Command actions_). A stop button lists what it stops before it is pressed.
- `show_ui` (`a2ui-*`): drawn at its `create` row only, read whole from the surface route. Components are this design system's primitives, never `@a2ui/react`; Text strips links, pictures and real HTML tags, never other text between `<` and `>`. Typed values are saved as drafts, an obscured field's never; one refused `UI_SURFACE_CHANGED` is read again and resent without the pointers the agent wrote. Media plays from a `blob:` URL made on Play and revoked on unmount. What became of a press is said on the card's one status line, there from the start (`PressStatus`), and marked inside the button's own padding: a press never changes the card's height, which would move the next button from under the pointer.
- The gallery and pictures load through `LocalImageLoaderContext`; the renderer never fetches one by URL.
- A read a card needs (its form, a picture, a question's page listing) goes through `components/use-retried-read.ts`: it is read again on Retry and once the daemon is back, and "could not be read" is never said as "deleted". The failure is drawn in the loading state's own box (`UnreadPicture`), so nothing around it moves. A sound or a clip the user had asked for is read again too, but plays by itself only after a press (`unasked`), and its player keeps the button's box.
- Nothing heavy is read ahead of the reader: a picture in text, on a screenshot card, a thumbnail, a gallery's tile or a `show_ui` card's picture is asked for only once its place is within one screen's height of the view and not folded away (`components/use-near-read.ts`, `useSeen` with `near`), measured from the box that scrolls (`components/when-seen.ts`; a margin of the page's own ends at the shell's edge), and asked anew for each file. A new kind of picture goes through it, or a long thread costs a paired phone its every byte.
- So a place is known before its picture: a page of rows read to be drawn asks once for the sizes of its local pictures (`pageToDraw` in `chats/picture-sizes.ts`; a page read for anything else is read plain; `POST /v1/chats/:runId/image-sizes` reads headers only) and is laid in when they came or their time ran out.
- A local picture in text or on a screenshot card goes through `chats/local-picture.tsx`: one whose size came with its row stands in its own box from the first frame, never lower than the one line its Retry takes; any other keeps one `PictureFrame` through loading, failure and the picture until the thread is opened again, since a size learnt late would push the text around it. Only a picture drawn lower than half the frame leaves it once it is read, for its own size (user decision 2026-12-25), and never one above the text on screen. A file the daemon refused before that frame is one line.
- A picture that opens the viewer (`ZOOMABLE_TRIGGER_CLASS`) takes no drag and no long-press menu on a touch screen (`.picture-opener` in `styles/global.css`): iOS starts either under a resting finger, and the swipe that follows scrolls nothing. The viewer's own picture keeps that menu, the only place a phone saves or copies one.
- A comparison's reason stands under its table on every screen, never in a tooltip (user decision 2026-12-25).
- Charts key rows by position, never by series name, and `null` stays a gap. Metrics colour a delta by stated sentiment, never by sign.
- A workflow launch is recognised by a `workflow_info` row, never by tool name.
- The Script card draws each call's own elements inside it; approval requests, actions and calls stay in the flow behind a link line (`SCRIPT_LINK_KINDS`). An error that is a failed call's envelope reads as its reason (`chats/call-error.ts`).

## Recommendations and lessons

- Figures are the daemon's (`teamStats.population`, `measureRecommendationsTextChange`), never folded or added up here. A contradiction cannot be ticked before an option is picked, and a move's two sides tick together: the daemon refuses otherwise.
- A system analysis's card offers Create cards, Implement right away and Keep as report instead of Apply; nothing is preselected in its project dialog.

## Proposal cards

- `run_team`'s start is `AgentStartCard`: one question for the whole group, a line an agent (what it does, its app, model and account), its whole task behind a press. The agent's own idea asks "Split this between 2 agents?" with **Not now**; a start the user asked for asks "Start 2 agents?" with **Decline**. It names an account other than the chat's and leaving plan mode, and a queue never holds its Start. One the user wrote past says so (cause `moved-on`), never that it expired. A change of the chat's agents stays `RunChangeCard`.
- `propose_team`: `TeamProposalCard`. A replacement draws only what changes (user decision), an unknown field under its own name and never dropped, a cut value shown as cut; a member's private instructions never whole. A project's own changes are summed up from the card's `overlay.view`, always over the file's whole diff (`overlay.diffText`, folded as Exact file changes): the summary may leave a field or an order out, the card never does. With no view, one that does not read, or a summary that states nothing, the diff stands open alone. `stage-graph-flow.tsx` stays `lazy()` behind `StageGraph`, the only chat-reachable importer of `@xyflow/react` and `elkjs`.
- `save_plugin`: `pluginCardOf` is the twin of the daemon's `pluginCardInput`. The ticks of its agent steps go to the daemon before the answer does, and Approve waits for them (`chats/plugin-steps.tsx`, which Review draws too).
- A plugin's message and its Start card (`chats/plugin-message-card.tsx`) are drawn from a row that holds only ids: the words are read when the card is, never folded into the transcript, a copy or a search. An answer is drawn in the place of the buttons, so a row keeps its height.
- **Trust this folder**: one button wherever the refusal is drawn, only while the refusal is still open (`readOpenRefusals`). The words are the adapter's; the renderer never names the CLI, and a refused row offers no Retry. `WORKED_KINDS` is a twin of the daemon's.

## Events and thread cards (the manager's chat)

- Every agent-interaction event is ONE card, `AgentEventCard`, routed in `transcript-item.tsx` from structured rows (`agent-event-payload.ts`). One card per question: its answer is drawn on it (`pairCallAnswers`). A monitor's row with no end says running only while run state's `monitors` lists it, and states nothing otherwise.
- A Done or failure row and the Inbox card are drawn from one record, the board's live card (user decision 2026-12-07). A row's fate line is decided only in `chats/thread-row-fate.ts`, from the row's own facts, and a row keeps its own outcome through later acts on its thread. A plain finish waits on the user too. A Done card whose thread works, asks or failed since says that instead of Done and offers no Hide or Archive (`reopenedKindOf`).
- The chats one message of the manager's names that still wait are one list (`command-center/manager-chat-list.tsx`), a row each with one button: a decision or a failure opens its card in Needs you, a finish opens the thread. A row and the Needs you card take their acts from one place (`use-chat-card-actions.tsx`); a settled one folds to its fate line.
- A thread's report is the board's (`CommandCenterCard.report`), never `RunDto.lastMessage`, which may be the user's.
- A card's one way into its thread is Open chat, drawn by `ThreadCardActions` in a transcript and by `OpenChatButton` in the Needs you window, never a button of the card's own.
- **The chats the manager started** are live rows where it started them (`chats/work-rows.tsx`, user decision 2026-12-31): one block a group, a row each from its start to its report, with the presses of any chat's row in the same state (`useManagerChatEnd`). How one stands is read in `work-reading.ts` from the board's live card, never from the start's own rows. The finish a row shows is drawn nowhere else (`claimed-finishes.ts`); a finish of a chat the manager did not start, and a later one, stay rows of their own. The row stacks by the width of its block (`compact:`), never the window's. A row above the reader that changes its height by itself, here or in any chat that started others, moves nothing on screen (`steady-transcript.ts`), and an opening waits for the groups it draws. A refused `start_thread` is a step of the agent's, never a row. A start of a build before groups is one such row without the board's state.
- `answer_question` draws `ThreadAnswerCard`: what was answered for the user, or why nothing was sent. In the thread the answered card names the manager and the user's own words (`userWords`).
- Reply is a card's message box with its own per-device draft, never a second chat. Its staged pictures and failed-send reason live by run id outside the component, so neither a closed card nor a reload loses them. A reply changed while it was on its way stays whole, words and pictures; pictures only added meanwhile stay alone.
- Settings notices (`settingsNotice` rows) are drawn from the readings Settings itself uses and disappear once resolved or dismissed on any device. A destination's sign-in is never offered on a paired device.
- A host row whose whole sentence a loaded card already says is not drawn (`rowsShownOnCards`), matched on the exact sentence and row shape.
- `answer-block.tsx`'s `markedAnswerIds` is a twin of the daemon's reading.

## Artifacts

- The frame's sandbox, links, folder button and answers follow `network-constraints.md` item 3. The page is served by the daemon, never put in `srcdoc`, loaded with `referrerPolicy="no-referrer"`, and keyed by `${artifactId}:${version}`.
- Everything crosses by `postMessage` filtered on `event.source`. A picture click, an Escape, a folder press and answers count only while the frame holds focus, so a page cannot act on the app unprompted; scroll gestures count either way (`FRAME_GESTURE_EVENT`).
- The platform's Back from inside a page closes the full-screen view; the page's own history steps stay the page's (`ARTIFACT_HISTORY_MARK`). Without a Navigation API a close steps back one entry at a time and never past the entry under the view (`stepBack`). Never trust a count the page posts, never `history.go` past the app's first entry.
- A page's picks wait in one outbox per page (`artifact-answers-outbox.ts`), one save at a time, until the daemon has them; only a pick the daemon refused is dropped, and the page keeps saying so.
- A load that never announced itself is loaded again once, by the host (`reload-frame.ts`): the page's own reload carries no cookie, so a paired device's gateway refuses it.
- A `show_artifact` row is never claimed into a call card (`UNCLAIMABLE_KINDS`).
- A saved file must look like the framed page: `ARTIFACT_FILE_CSP` is a twin of the daemon's `artifact-page.ts`, inserted into a parsed `<head>`, never by text splice.
- Host links open only `http:`, `https:` and `mailto:` (`shared/link-schemes.ts`). Every Save control reads `ArtifactSaver.canSave`; one save at a time.
- Share (`use-artifact-sharing.ts`): the link is read from the daemon each time the panel opens, only for an uploaded share, and never kept in the list. `shares_changed` never reaches a paired device, which re-reads on its own presses. Settings → Sharing checks a place only on Check, never on open.

## Shells (`chats/shell-activity.ts`)

- Detached state comes from the daemon's `shell_open` / `shell_info` rows, never from a text match; `readLaunchHandle` stays strict and anchored at the start of the reply. A failed kill is not a kill.
- Foreground commands are gated on `isSettledRunStatus`; detached ones are not. The whole gate is `shellsByAgent` in `chats/screen/use-thread-work.tsx`, and every count flattens that map.