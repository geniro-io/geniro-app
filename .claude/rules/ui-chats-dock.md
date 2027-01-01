---
description: Chats page — cards that wait on the user above the composer, question drafts, answers and refusals
paths:
  - "apps/ui/src/renderer/chats/pinned-requests*"
  - "apps/ui/src/renderer/chats/docked-cards-context*"
  - "apps/ui/src/renderer/chats/hosted-chat-dock*"
  - "apps/ui/src/renderer/chats/approval-card*"
  - "apps/ui/src/renderer/chats/approval-option*"
  - "apps/ui/src/renderer/chats/approval-request-body*"
  - "apps/ui/src/renderer/chats/permission-*"
  - "apps/ui/src/renderer/chats/question-*"
  - "apps/ui/src/renderer/chats/answer-*"
  - "apps/ui/src/renderer/chats/closed-answer*"
  - "apps/ui/src/renderer/chats/expired-note*"
  - "apps/ui/src/renderer/chats/waiting-cards*"
  - "apps/ui/src/renderer/chats/use-answered-requests*"
  - "apps/ui/src/renderer/chats/use-dock-*"
  - "apps/ui/src/renderer/chats/use-draft-room*"
  - "apps/ui/src/renderer/chats/use-keep-field-in-view*"
  - "apps/ui/src/renderer/chats/use-held-send*"
  - "apps/ui/src/renderer/chats/use-pull-to-fold*"
  - "apps/ui/src/renderer/chats/use-question-answers*"
  - "apps/ui/src/renderer/chats/use-one-shot-verdict*"
  - "apps/ui/src/renderer/chats/verdict-*"
  - "apps/ui/src/renderer/chats/thread-question-*"
  - "apps/ui/src/renderer/chats/sign-in*"
  - "apps/ui/src/renderer/chats/use-run-sign-ins*"
  - "apps/ui/src/renderer/chats/screen/use-request-card*"
  - "apps/ui/src/renderer/chats/screen/use-approval-answers*"
  - "apps/ui/src/renderer/chats/screen/use-manager-dock*"
  - "apps/ui/src/renderer/chats/screen/thread-dock*"
  - "apps/ui/src/renderer/components/sign-in-action*"
---
# Chats — the dock and questions

## The dock above the composer (user decisions)

- The message box never leaves the chat for a card (user decision): a card that waits stands open above it with an answer field of its own, in the manager's chat too, and one that arrives takes neither the box's place, its text nor its caret. Its arrival never changes the box's `look`, which would mount the field anew. The one exception is an answer typed under a phone's keyboard (below). The card folds to a line by its own button, on a phone also by a pull down on a card that stands at its top (user decision; `use-pull-to-fold.ts`, passive listeners only, so the card’s own scroll never waits for it), and pressing the line brings it back with all it held.
- `PinnedRequests` holds every card that waits on the user: each open question and approval, the run's newest unapplied recommendations card, each lessons card with an unsettled lesson. Never a `show_ui` form, an agent's button, an artifact page or a notice card.
- **The manager's chat** (user decisions): its own cards stand open; every card of another chat, whatever it asks, waits folded in one line under them that counts all of them, and one that arrives opens nothing and moves nothing (`foldsInManager`, `useManagerDock`). One card is open at a time, in one `PinnedRequests`, never two docks. The card of a chat the manager started stands in that chat's row in the feed while the line is folded and in the dock while it is open, never in both; while its answer is on the way it stays where it was pressed. On a phone the row's field is a button that types in the dock, focused in the press itself.
- An answer refused because its question had closed stays docked but waits on nothing (`DockCard.notSent`): the header counts it apart, and an open card is shown before it. The Inbox lists it as its own kind (`unsent`), never as a question.
- The run's sign-ins card stands first and never counts as Needs you; it appears only once this opening's run state is read. Only questions and approvals make a thread Needs you: a docked analysis or lessons card never does, and the open chat's header, its row in the list and the Command Center say the same of the chat.
- Asking what a run needs signed in never starts a CLI or an MCP server: a CLI's servers are judged per account from their last folderless listing, because a listing in the run's folder would launch them (`NeededSignInsService`). A failed turn's sign-in is for the account that turn ran on (`sign-in-resolver.ts`); where several could be it there is no button, since a pick could sign the wrong one in.
- Cards come from the window and `RunStateDto.waitingCards`, so one above the loaded page pins too. Its slot in the feed draws nothing but the place a jump lands on (`DockedRowAnchor`), never a second live card.
- Several cards are one frame with ‹ 1 of 2 › in the shown card's own head, never tabs. The dock is as tall as its cards and scrolls beyond what the chat leaves; its action row sticks to its foot (`TranscriptCardFooter`). In a short chat a long draft gives way first (`useDraftRoom`); a line of the transcript stays, and the messages above a question never take an option it would otherwise show (`chats/question-context-room.ts`), whose measuring leaves the transcript where it was. The pages a question was asked about never leave its card, however tall the question: the card scrolls.
- Under a phone's keyboard what is typed in keeps the room (user decision; `useDockTyping`), from the moment the keyboard has its room until it is away. Any field of the chat other than the dock's own, a card's Reply box included, counts as a message. An answer: the chat's header stays, the message box and the dock's controls leave, the answer field stands on the action row and the question scrolls above it; the card scrolls once, as the keyboard opens, and never while typing. A message: the dock shows as its one line, the stored fold untouched.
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
- A thread's request relayed to the manager (`thread_question`) draws the thread's own `ApprovalCard` inside `ThreadQuestionCard`, never a second card body. A picture sent with the answer goes to the thread, never into a manager turn; one taken from the manager's composer moves onto the card's held answer when the question turns out closed (`addToHeldAnswer`), so Send as a message carries it. Its context messages are read through one reader, only once Show messages, an icon in the card's head, is pressed (`QuestionContextFold`); Settled, it is two lines on a ground of its own: the chat's name with what came of it, then the question or the answer, then a note typed beside a button (`ThreadReceipt`, user decision, the one exception to the plain line an answered card folds to, `ui-chats-cards.md`); never the chat's handle, faces or labels. One closed with no answer keeps an answer that was never sent, with Send as a message, in sight while folded.
- `answer-block.tsx`'s `markedAnswerIds` is a twin of the daemon's reading.
