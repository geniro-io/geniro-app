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
  - "apps/ui/src/renderer/chats/use-own-card-first*"
  - "apps/ui/src/renderer/chats/use-unasked-card*"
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

- The message box never leaves the chat for a card (user decision): a card that waits stands open above it with an answer field of its own, in the manager's chat too, and one that arrives takes neither the box's place, its text nor its caret. Its arrival never changes the box's `look`, which would mount the field anew. The one exception is an answer typed under a phone's keyboard. The card folds to a line by its own button, on a phone also by a pull down on a card that stands at its top (user decision), and pressing the line brings it back with all it held. Every card opens at its start, never where the last one was scrolled to.
- `PinnedRequests` holds every card that waits on the user: questions, approvals, recommendations, lessons. Never a `show_ui` form, an agent's button, an artifact page or a notice card.
- **The manager's chat** (user decisions): every card that waits opens by itself, those of other chats too, one at a time, in one `PinnedRequests`, never two docks. Its own card comes first and the others wait under it in one line that counts them; its own that arrives over another's takes the place only once the user neither types in that card nor handles it, and nothing typed is lost. Another chat's card that arrives takes the place of none. A card that takes another's place takes no press and no key for its first half second (`useUnaskedCard`), whoever put the other away, the user's own answer included: when two devices answer at once, whose answer counted is known only after the change. Only a card the user went to (an arrow, the line, the fold, a press elsewhere in the chat: `bring`) answers at once, and a held key never answers. The focus goes to the card as a whole unless the user went to it or answered the one before. What the user folded stays folded until a new request comes. The card of a chat the manager started stands in that chat's row in the feed while the line is folded and in the dock while it is open, never in both.
- The run's sign-ins card stands first and never counts as Needs you. Only questions and approvals make a thread Needs you: a docked analysis or lessons card never does.
- Asking what a run needs signed in never starts a CLI or an MCP server: a CLI's servers are judged per account from their last folderless listing, because a listing in the run's folder would launch them.
- Several cards are one frame with ‹ 1 of 2 › in the shown card's own head, never tabs.
- Under a phone's keyboard what is typed in keeps the room (user decision).

## Questions

- A card is drawn from the row's `questions`, never from a CLI's tool name.
- What the user picked, typed or pasted is a draft kept per device (`useQuestionDraft`), keyed by the thread and the questions' content, never the request id and never `useState`.
- A worded answer to a question, and any answer with pictures, goes out in one request, sent again while its reply is lost, never as a verdict plus a message: a message ahead of its verdict closes the question.
- Allow, Don’t allow, a permission's option and Skip go out in one request per press, never repeated by itself, unlike a worded answer, or it could reach the agent after the user changed their mind. Never an answer as a socket emit: Socket.IO keeps what is emitted while down and sends it on the reconnect, ahead of a later press, so a Deny could arrive after an Allow the user took back. Only a settings card's Apply is a socket verdict, since its report returns on that socket.
- Every card body draws its refusal through `AnswerRefusalNote` and its closed foot through `ExpiredFoot` (`chats/answer-refusal.tsx`).
- A page's key is read from the run's artifact listing at draw time, never stored.
- A thread's request relayed to the manager draws the thread's own `ApprovalCard` inside `ThreadQuestionCard`, never a second card body. Settled, it is two lines on a ground of its own: the chat's name with what came of it, then the question or the answer, then a note typed beside a button (user decision, the one exception to the plain line an answered card folds to); never the chat's handle, faces or labels.
- Every event of another chat in the manager's feed is one `ThreadReceipt` on a card of its own (user decision): answered, closed and unsent requests, finishes dealt with, archived chats, an answer given for the user, and the chat's answer to a Reply. A new kind is an outcome of that component, never a second row. The live list of chats that wait (`ManagerChatList`) is not one of them. The words of a finish come from `thread-row-fate.ts` alone. Its check is grey, never the green of a chat that is Done now (user decision); in an ordinary chat an answered card's check stays green.
- A request that closed with an answer never sent reads **Answer not sent** and offers **Send as a message** and **Hide** from the start (user decision). The answer is a draft of this device, so is its Hide: every other device reads **No longer open** all along. Hide never drops the words; they stay inside the open row. Sent, the row keeps what went out (`sent-answers.ts`), since the draft is gone by then.
- A question that came back after the user answered it with a question (`askedBack`) shows **You asked**, the agent's reply and the same options; its first card then reads **You asked**, never You answered (user decision). In the manager's dock it keeps its place in the queue and is never brought on screen by itself (user decision): it carries **Replied**, and the arrow on its side, or the folded line, carries the unread dot until it was on screen.
- `markedAnswerIds` (`chats/answer-block.tsx`) is a twin of the daemon's reading: change both.
