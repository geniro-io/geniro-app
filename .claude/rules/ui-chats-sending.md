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
  - "apps/ui/src/renderer/chats/run-route*"
  - "apps/ui/src/renderer/daemon-api*"
---
# Chats — sending and the queue

## When a message queues

- Whether a message goes straight in or queues is decided by `followUpDelivery` alone (`chats/follow-up-delivery.ts`), never on `streaming`: the send path, the button, its hover sentence and the placeholder all read it.
- A card that waits on the user holds every message back, the turn running, parked or over: Send and Enter queue it, it is no answer to the card, and only Send now moves on from the card (user decision).

## Draining

- The daemon refuses the queue's own send `RUN_BUSY` while a turn started by a card's answer works (`ChatService.answerTurns`), or a retry would land inside that turn and, on Cursor, cut it short.
- An answer that comes after the user opened another thread touches nothing of that one: check `activeRunIdRef` before `setStreaming` or `setError`.
- A new press or send to a chat goes through `chats/run-route.ts`: the chat can have become its agents' team run while this window was offline.
- After a refusal Stop follows the status the daemon last said (`runsOnDaemon`), never the row this send marked `running`.

## Send now

- Send now checks the mid-turn channel of the run's lead, never `activeRun.agentKind`, which is null for team runs.
- A phone shows no tooltip, so an inert press draws its reason on the row.

## A send is never lost, doubled or hidden

- The text and attachments stay in the composer until the message is confirmed (user decision).
- A new chat's repeat goes out under the same `runId`. One that answers with a chat already written in or archived leaves that chat alone and starts another. The id is given up only on the daemon's own refusal, never once a press under it went unanswered.
- A call that sends a picture or a file never sets a time limit of its own: `timeoutFor` in `daemon-api.ts` grows the limit with the body, or a slow link never gets it through.
- A send is recognised in the thread by its id, never by its text alone: a live row without an id may precede a refusal.
- What was added to the box while its send was out stays there without the sent part, since nothing tells an addition from the next message typed ahead (user decision).

## Sent, read, not sent

- Never say "not read": the row that says it was read can lie outside the loaded window.
- Nothing dropped is sent again unasked. Whatever sends it again (Resend, the words put back into the composer, a Retry) names its `deliveryId` in `resends`, or two clients send it twice.

## Queue keys, attachments, folders

- Insert a pasted path with `execCommand('insertText')`, and give back a paste you cannot replace.
- A new path that sends a picture from a phone goes through `use-attachments.ts` or `pictureToSend`, which bring it under what a slow uplink carries.
- The renderer never re-creates a removed worktree (user decision): the message goes out as any other and the daemon picks the folder.
