---
description: Chats page — sending, the message queue, Send now, not-sent messages, attachments and pasted files
paths:
  - "apps/ui/src/renderer/chats/follow-up-delivery*"
  - "apps/ui/src/renderer/chats/use-message-queue*"
  - "apps/ui/src/renderer/chats/use-missed-turn-end*"
  - "apps/ui/src/renderer/chats/queued-message-store*"
  - "apps/ui/src/renderer/chats/composer-draft-store*"
  - "apps/ui/src/renderer/chats/draft-images*"
  - "apps/ui/src/renderer/chats/send-attempts*"
  - "apps/ui/src/renderer/chats/queued-strip*"
  - "apps/ui/src/renderer/chats/use-chat-run*"
  - "apps/ui/src/renderer/chats/not-sent-*"
  - "apps/ui/src/renderer/chats/message-composer*"
  - "apps/ui/src/renderer/chats/composer-placeholder*"
  - "apps/ui/src/renderer/chats/use-attachments*"
  - "apps/ui/src/renderer/chats/attach-files-button*"
  - "apps/ui/src/renderer/chats/use-file-attach*"
  - "apps/ui/src/renderer/chats/paste-file-paths*"
  - "apps/ui/src/renderer/chats/team-root*"
  - "apps/ui/src/renderer/chats/screen/use-new-turn*"
  - "apps/ui/src/renderer/chats/screen/use-follow-ups*"
  - "apps/ui/src/renderer/chats/screen/use-unsent-messages*"
  - "apps/ui/src/renderer/chats/screen/use-composer-drafts*"
---
# Chats — sending and the queue

## When a message queues

- The whole decision is `followUpDelivery` / `parkedReason` in `chats/follow-up-delivery.ts`, pinned row by row in its spec; the send path, button label, hover sentence and placeholder all read it. Never decide on `streaming` alone.
- A message goes straight in when the agent will read it soon, and queues when the agent is busy with something that blocks reading or the queue is non-empty.
  - While the agent is producing its reply, a message queues whatever background work is out. Background sub-agents and detached commands park the agent only once its reply is over.
  - A held turn (`holdingFor`) is not a working agent. A synchronous sub-agent wait is NOT a hold: a message typed then queues, since the CLI takes it only once the call returns.
  - An agent blocked in its own wait on sub-agents is parked by the daemon's word, never the renderer's guess. Foreground or background is the CLI's word too.
  - A team whose manager has ended its turn (`rootsWorking = 0`) takes a message at once.
- A card that waits on the user holds every message back, the turn running, parked or over (`cardWaits`, rule `behind-card`; user decision 2026-12-29): Send and Enter queue it, it is no answer to the card, and only Send now moves on from the card. A card that stands across turns holds nothing back. Until the opened chat's cards are read, its row's `awaiting` says whether one waits.
- Queueing behind an idle run kicks the drain. Never kick it while the agent is working.
- The daemon is the fact: `RUN_BUSY` means queue and retry, and its refusal is one whole sentence (`utils/run-busy.ts`), drawn whole under its row.

## Draining

- A thread's queue is sent with another thread open or another page on screen. A turn end lost with the connection is found on reconnect (`use-missed-turn-end.ts`): the chat screen re-reads, by id, every queued thread the list showed working at the drop, the open one excepted (its replay sends). A hosted thread (the manager) sends only while it is mounted, hidden included, so a queue left in its storage mounts it at launch.
- A message whose editor is open never goes out by itself, in the chat's queue and a call's: when its turn comes the queue waits there, never passing it, and goes on once the editor closes (`useHeldQueues`), as its run then stands. Changed words keep their editor open past its row, the thread, a folded call and a reload (`queued-edits.ts`, stored as the composers' drafts are), so their message waits for as long; an editor left unchanged closes. Save, Cancel and the message leaving its queue forget them. Several rows can be edited at once. The editor and the summary say so once closing would send it at once (`dueOnceEdited`), and never that it waits for a press.
- A pause ends with the queue it was set on: a run whose queue emptied, however it did, is never paused.
- A stored queue too large for the device keeps its words and counts the pictures it lost (`lostImages`): its queue comes back paused, its row says so, and no drain, Resume or turn end ever sends it (`goesByItself`): only its own Send now does, and never empty. The messages behind it pass it.
- A Stop leaves the queue standing on every surface; its head waits for its Send. Two things still go out after it: a message written after the Stop while the turn is still ending, and a row whose Send now that turn refused, before the Stop or after it, which goes first and exactly once. That refusal belongs to the turn (`refusedByTurnRef`), not to the row's drawn outcome, so it outlives opening another thread. Every drain on a settle asks `queueReleasedBy`, never `settleReleasesQueue` alone.
- When the last card that held a chat's messages back is gone (`queueAfterCard`): answered, the end of the turn the answer starts or goes on with sends the queue, at once if the agent is only parked and the answer is not a team lead's own; closed unanswered with no turn running, `cardClosed` asks the daemon for the run's status and sends it then. Never merely on the verdict: the message would overtake the answer.
- The daemon refuses the queue's own send `RUN_BUSY` while a turn started by a card's answer works (`ChatService.answerTurns`), or a retry would land inside that turn and, on Cursor, cut it short.
- An answer that comes after the user opened another thread touches nothing of that one: check `activeRunIdRef` before `setStreaming` or `setError`.
- The live announce drains once, on the transition into held; `queueMayDrainAfterReplay` treats a held run as drainable. The run row and the composer's holding map follow one rule (`heldAfterAnnounce`).
- A chat can become its agents' team run while this window is offline, its row still saying chat: a message, a review, a press on an agent's button or card and a Stop go through `chats/run-route.ts`, which asks the team route once the chat route has refused `NOT_A_CHAT_RUN` (refused before anything was done, so nothing goes twice). A review or a press that waits goes once the chat's own agent is free, never only once the agents it started are done: both stores learn from `onRunsChanged` that the chat leads, a press also from the row it reads.
- The drain POSTs `waitForAnswer: true`: `RUN_AWAITS_ANSWER` keeps the message queued with no banner until the answer's own turn ends, in a chat and a team run alike, for a question asked inside a running turn too; the strip then names the card (`awaitsAnswer`), never the turn. After a refusal Stop follows the status the daemon last said (`runsOnDaemon`), never the row this send marked `running`. `RUN_AWAITS_SIGN_IN` keeps it with the daemon's sentence and tries again on `sign_ins_changed` and after a reconnect, at once when that change was heard while the refused send was out. Its Send now stays live.

## Send now

- It checks the mid-turn channel of the agent the message lands in (the run's lead), never `activeRun.agentKind` alone, which is null for team runs.
- It POSTs `backgroundWork: 'ask'` and no `waitForAnswer`: pressing it is the user moving on from the card. A message that would cancel running sub-agents is refused `FOLLOW_UP_CANCELS_SUBAGENTS`, which opens the confirm; confirming POSTs `'cancel'`.
- A refused row keeps its own sentence and an inert Send now while the refusal stands; a settled turn's drain retires them. When a `RUN_BUSY` arrives late: with the turn already over, by a Stop or not, the row goes first and is drained at once, since no settle is left to do it; with another run open and the turn still running, it leaves a plain row. A phone shows no tooltip, so an inert press draws its reason on the row.

## A send is never lost, doubled or hidden

- The text and attachments stay in the composer until the message is confirmed (user decision; `usePendingSends`): by the daemon's answer, the message's own row coming back, or the queue taking it. `confirmSend` takes out only what was sent. The thread does not read as working meanwhile unless the daemon says so.
- The message is always in sight in exactly one place: its box, its queue row or the thread. The thread holds back the live row of a send still in flight (`useRunStream`'s `holdRow` / `holdBack`) and draws it in the commit that frees its holder. Never draw the live copy ahead of its box or queue row. After a lost answer `readBackLostSend` reads the row again; only while that read cannot tell may both show.
- An unconfirmed send keeps its id and first press time (`chats/send-attempts.ts`): the same content sent again reuses the id, so a message the daemon took is replayed, never run twice. A new chat and a team start carry a client `runId` the same way; a new chat's repeat that answers with a chat already written in or archived leaves that one alone and starts another (`startChatFrom`). That id is given up only on the daemon's own refusal, never once a press under it went unanswered.
- A repeat of a press the daemon may already have run raises no working state of its own, and one the daemon already holds never goes into the queue: it would leave as a send that starts no turn, and the next message would wait for a turn end that never comes. A queued message whose answer was lost is marked `answerLost` (kept across a reload); once its repeat is taken, `goOnIfSettled` asks the daemon for the run's status and sends the next one if the run has settled. The same goes for a turn end heard while a message was still being sent (`endedMidSendRef`): a fast turn can end before its send is answered, and no other end follows.
- An answer is lost also when its headers came and its body did not: `daemon-api.ts` reads the body inside the request, so `daemonAnswerLost` holds for both. It takes the timeout from the signal, never from the error's name: WebKit reports its own timeout as `AbortError`, "Fetch is aborted".
- Every request gets 30 s plus the time its body needs at 16 KB/s, five minutes at most (`timeoutFor` in `daemon-api.ts`): cut at a flat 30 s, a message with pictures never got through a slow link, however often it was sent again. A call that sends a picture or a file never sets a shorter limit of its own.
- A 502 or later without the daemon's envelope is no answer either: the gateway or a tunnel spoke in its place (`daemonNotReached`).
- A queued row whose message the open thread holds under its id leaves the queue with its error (`leaveShown`), and a send whose answer was lost asks the thread first and repeats only when it is not there (`threadText`). By the id, never by the text alone: a live row without an id may precede a refusal.
- While an answer is on its way, a message whose copy the thread already shows is read back by its row (`answeredOrReadBack`): the id on it is the daemon's word, so its box or queue row is freed without waiting for the request to time out.
- A queued row that may have been taken keeps its id when it is rewritten, in the chat's queue and a call's: the daemon then takes the new words only if it never took the first ones. When it did (`CLIENT_MESSAGE_ID_CONFLICT`), the new words stay in the queue as a second message (`firstSent`), which only a press sends, over a reload too; a call's message without pictures goes back to its field instead.
- Retry on the strip above the box repeats only the message that failed, so one id never carries two contents. Over changed words, pictures or start terms it sends nothing (`changed` in `send-attempts.ts`): the strip says the first version may have arrived, without a Retry, and only Send makes the change a second message. A Retry that ends in the queue keeps its mark that it may have been taken.
- A confirmation takes a message out of its box only while the box still holds it whole (`takeConfirmed`). What was added while its send was out stays without it, since nothing tells an addition from the next message typed ahead (user decision 2026-12-30); once that send failed, any change makes the box another message, left as it is. A queue row whose editor is open leaves only when the editor closes; the queue never sends a row the thread already shows (`nextOf`), it goes on to the next one, after a reconnect only once the daemon says no turn runs.
- A send from a window parked off the tail goes out first and reads the newest page after.
- What a composer holds survives a reload (`chats/composer-draft-store.ts`, per surface scope as the queue): text and staged pictures per box, pictures sharing one budget with question drafts (`draft-images.ts`, a picture over it comes back as a notice), the box's unconfirmed send (stored before the POST, restored as unanswered so Send repeats its id) and the ids a dropped message's words stand for. No box is dropped to make room for another, and a draft the browser would not keep is said so (`unsaved`). A draft is stored only as its box holds it, so it goes exactly where the box is cleared; a deleted thread's goes with it and is not written back by the screen closing it (`forget`).
- Send waits for `useAttachments().reading` and uploads; each carries its owning thread.
- Every send carries a press trace (`chats/send-trace.ts`), diagnostics only: it never changes a send. Keep the `data-queued-client-id` and `data-user-item-id` markers.

## Sent, read, not sent

- Under a message that joined a running turn stands **Sent**, then **Read** (`deliveryWordOf`), from `message_read` rows. Never say "not read": the row that says it was read can lie outside the loaded window. A message that opened a turn, and one from a daemon that did not report reads (no `readReported`), says neither. A surface that reads its own rows (the call conversation dialog) adds them through `useDeliveriesWith`, or a read message stays Sent there.
- A message a turn accepted and then dropped (`unsentMessages`, paired by `deliveryId`) is drawn "Not sent" with Resend; rules in `chats/not-sent-messages.ts`. Nothing is sent again unasked, and each at most once from any client: whatever sends it again (Resend, the words put back into the composer, a Retry) names its `deliveryId` in `resends`. `MessageSendService` answers a repeat with the row that already did (409 `ALREADY_RESENT` when the text differs), and that row, which every client gets, takes the Resend away. Such an answer starts no turn: `startTurn` takes its working state back unless the daemon says the run works, and answers `no-turn`, on which the queue sends its next message itself. Only a LIVE marker restores, only into an empty composer, and never a callee's message; a callee's Resend goes back to its own call, never to the lead. A Resend refused for good (`isResendRefused`) leaves the queue; words the user rewrote there go into the thread's composer or parked draft, after what it holds (`giveBackRefused`), and only a press sends them.

## Queue keys, attachments, folders

- The queue of a call's messages is `ui-chats-calls.md`.
- Queue drag: call `preventDefault` on `dragover` first, then decide what to move; never return early over the dragged row.
- The paperclip is an `<input type="file">`, which also works on a phone. There every picture the browser can open is attached as a picture, shrunk and re-encoded where it must be (iPhone screenshots and photos over the size cap; HEIC, which iOS hands over when its picker is set to the current format or the photo comes from Files); anything else, a GIF over the cap included, is uploaded first (`POST /v1/chats/uploads`) and becomes the copy's path. On the Mac a picture over the cap or of another type becomes its own path. Insert a pasted path with `execCommand('insertText')`, and give back a paste you cannot replace.
- From a phone a picture is brought under `PHONE_ATTACHMENT_BYTES` (`use-attachments.ts`), since a request and the gateway both end at five minutes: a full message of them must cross a 28 KB/s uplink before that. A GIF keeps the daemon's cap, so it goes on moving. A task's uploads and description pastes go through `pictureToSend`; a new path that sends a picture uses one of the two. The Mac's sizes stay as they were.
- The renderer never re-creates a removed worktree (user decision): the message goes out as any other and the daemon picks the folder (`TurnFolderService`, `daemon-agent-turns.md`).
