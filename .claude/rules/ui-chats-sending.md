---
description: Chats page — sending, the message queue, Send now, not-sent messages, attachments and pasted files
paths:
  - "apps/ui/src/renderer/chats/follow-up-delivery*"
  - "apps/ui/src/renderer/chats/use-message-queue*"
  - "apps/ui/src/renderer/chats/queued-message-store*"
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
---

# Chats — sending and the queue

**Sending and the queue:**

- The whole send/queue decision is `followUpDelivery`/`parkedReason` in `chats/follow-up-delivery.ts`, pinned row by row in its spec. The send path, button label, hover sentence and placeholder all read it.
- Principle: a message goes straight in when the agent will read it soon, and queues when the agent is busy with something that blocks reading.
- `sendFollowUp` queues when the agent is working or when the queue is non-empty. Never decide on `streaming` alone.
- Queueing behind an idle run kicks the drain. Never kick it while the agent is working.
- RUN_BUSY from the daemon means queue and retry. The daemon is the fact, and the renderer's `streaming` is only a belief. A Send-now it refuses draws the daemon's sentence whole, on a line of its own under its row (`steerOutcomes`, per row, `queued-refusal`) while the row's controls keep their one line at every width, and that row's Send now stays inert while the refusal stands — each refused row keeps its own, and a settled turn's drain retires them; a refusal with no sentence (the sub-agent confirm) keeps it pressable. A press of an inert Send now whose agent has no mid-turn channel draws that reason on the row, since a phone shows no tooltip.
- The composer refuses no geniro command itself.
- Whether a unit is foreground or background is the CLI's own word, as announced by the daemon. Never guess it.
- A Stop leaves the queue standing on every surface, the hosted chats included: only `settleReleasesQueue` decides whether a settle drains. The head waits for its Send.
- A held turn (`holdingFor`, its unit `holdingUnit`) is not a working agent. The live announce drains once, on the transition into held. `queueMayDrainAfterReplay` treats a held run as drainable. Every non-terminal status write carries the hold it is written under (`ChatService.setRunStatus`), and the run row and the composer's holding map follow one rule (`heldAfterAnnounce`): an explicit count decides, a settle ends the hold, a `running` without a count asserts nothing — the two parted on that last case, and a thread read "Waiting for 1 background task" while its composer queued.
- A synchronous sub-agent wait (claude's Agent or Task call without `run_in_background`) is NOT a hold, and a message typed then queues: claude takes a message written during it only once the call returns (measured on 2.1.333: written 4 s into the sub-agent, taken at its return 44 s later; its docs: a message with no `priority` is read "as soon as the tool calls it is running finish"). The working line still says it waits (the activity phrase, `launchToolNames`). After the reply of a background sub-agent's turn, a message is read at once (measured the same way), which is the hold above.
- A team whose manager has ended its turn (`rootsWorking = 0`) takes a message at once.
- While the agent is producing its reply, a typed message queues whatever background work is out. Background sub-agents and a detached command (`subagentsOut`, `shellsOpen`) park the agent only once its reply is over (its terminal item ended `streaming`, the turn is `held`, or — in a team — the daemon stopped counting the held lead in `rootsWorking`): the daemon counts them across turn boundaries, so they never decide a send mid-reply, here or in `queueMayDrainAfterReplay`. An agent blocked in its own wait on sub-agents is parked by the daemon's word, not the renderer's: claude's held turn, codex's `wait` (announced as `turn_held`), a manager's `await_agent` (`awaitingCalls`), each kept for a short gap after the wait returns so a polling agent is not read as busy between two waits.
- A send leaves the text and attachments in the composer until the message is confirmed (user decision): `usePendingSends` holds the box, so the Send button is a loader and a second press does nothing, and the thread does not read as working meanwhile unless the daemon says it does. A confirmation is the daemon's answer, the message's own row coming back in the transcript (`transcriptHolds`, by `clientMessageId`; a live row comes before the daemon stamps that id, so once the answer is lost `readBackLostSend` reads the row again), or the queue taking it; `confirmSend` then takes out only what was sent, from the box on screen or its draft. A new chat's message moves to its thread's box before that thread opens (`handDraftTo`).
- An unconfirmed send keeps its id and its first press time (`chats/send-attempts.ts`): the same content sent again from the same box — the strip's Retry, Send or Queue, a card's Reply — reuses the id, so a message the daemon took before the answer was lost is replayed, never run twice. A new chat and a team start carry a client `runId` the same way (`MessageSendService.startRun`), so a Retry opens no second thread. Its strip reads `sendFailureOf` (`chats/send-failure.ts`): the daemon's sentence, or a plain one for a lost connection with the technical text behind Details. The thread screen's one error strip stands in the composer's `alert` slot, at the field's width, right above it.
- A message a turn accepted and then dropped (`unsentMessages` on a `system` row, paired by the user row's `deliveryId`) is drawn "Not sent" with Resend, quoting the CLI's `unsentReason` when it refused the message; the rules live in `chats/not-sent-messages.ts`. A `message_agent` "delivered" row whose `followUpId` a later "not delivered" row names draws nothing (`callFollowUpId`). Nothing is sent again unasked. Only a LIVE marker restores, and only into an empty composer (`restoreIntoEmpty`); a callee's message is never restored, since the composer feeds the run's lead; Resend goes through the queue with `followUpDelivery`'s kick, and a callee's message back to its own call (`callTargetOf`), never to the lead. A marker whose messages are all on screen draws nothing itself.
- Every composer send carries a press trace (`chats/send-trace.ts`): the press time and `followUpDelivery`'s decision, kept on the `QueuedMessage` and re-sent by the drain and Send now, stored by the daemon on the user row (`payload.pressTrace`). The tracer logs the press and the first frame its queue row or bubble is on screen, read from `data-queued-client-id` and `data-user-item-id`; keep both markers. Diagnostics only: it never changes a send, and a trace the queue store cannot read is dropped, never the message.
- Send waits for `useAttachments().reading` and for uploads (`attachBusy`). Each read and upload carries its owning thread.
- "Send now" checks the mid-turn channel of the agent the message lands in (the run's lead, the trigger's member), never `activeRun.agentKind` alone (it is null for team runs).
- A Send-now press POSTs `backgroundWork: 'ask'`. A message that would cancel running sub-agents (cursor, sub-agent sessions) is refused `FOLLOW_UP_CANCELS_SUBAGENTS`, which opens the confirm (`subagentCancelAsk`) with the daemon's sentence; confirming POSTs `'cancel'`, and the question goes when its message leaves the queue.
- The drain POSTs `waitForAnswer: true`. While a card a new turn would retire waits for the user, the daemon refuses it `RUN_AWAITS_ANSWER`: the message stays queued, no banner, and the answer's own turn ending fires the drain again. A Send-now press carries no such term, since pressing it is the user moving on from the card.
- Queue drag: call `preventDefault` on `dragover` first, then decide what to move. Never return early over the dragged row.
- The paperclip is an `<input type="file">`, which also works on a phone. A non-image file becomes its path. On a phone it is uploaded first (`POST /v1/chats/uploads`).
- A pasted non-image file becomes its path (`chats/paste-file-paths.ts`). Insert it with `execCommand('insertText')`. Give back a paste you cannot replace.
- The renderer never re-creates a removed worktree (user decision): a message, a Retry, an Apply or a button press into a chat whose folder is gone goes out as any other, and the daemon starts the turn in the folder the worktree came from (`TurnFolderService`, `.claude/rules/daemon-agent-turns.md`), announcing the moved row on `runs_changed` with no `startSha`, so its changes chip hides.
