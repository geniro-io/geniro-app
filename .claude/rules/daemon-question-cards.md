---
description: Question cards — standing ask_user_question cards and deferred questions for team members
paths:
  - 'apps/daemon/src/v1/agents/**/standing-questions*'
  - 'apps/daemon/src/v1/agents/**/host-question*'
  - 'apps/daemon/src/v1/agents/**/pending-question*'
  - 'apps/daemon/src/v1/agents/**/card-questions*'
  - 'apps/daemon/src/v1/agents/**/team-member-questions*'
  - 'apps/daemon/src/v1/agents/**/unanswerable*'
  - 'apps/daemon/src/v1/agents/**/user-question*'
  - 'apps/daemon/src/v1/agents/**/approval-*'
  - 'apps/daemon/src/v1/teams/**/answer-images*'
  - 'apps/daemon/src/v1/agents/adapters/**/*question*'
  - 'apps/daemon/src/v1/mcp/tools/ask-user-question/**'
---

# Question cards

## One card per question

- A standing `ask_user_question` card belongs to the TURN, not the MCP call (`utils/standing-questions.ts`): an abandoned call detaches, an identical re-ask adopts, an early answer is held for the next ask, a reworded question is a new card. The key is title + questions.
- A question whose card outlived its turn is not put twice either. A later turn that asks it again gets `posted` while the card stands; a team member whose answer still waits for its running turn to end gets that answer, once, and is not woken with it (`MemberQuestionCards.standing`). There the same title, questions and option labels are the same question (`sameQuestions`): an agent retypes the card, and an option's description comes out in other words.
- An answer a call has had is never handed out as an answer again. The same key asked again in the same turn by the same asker raises no card and fails `ALREADY_ANSWERED`, the old answer quoted in a part of its own as history with its time: an answer can reach the call and miss the model, and a script must not read a new yes (`UserQuestionBroker`, in memory, so a restart forgets it). A message of the user's delivered to a member forgets that member's answers, a Stop forgets the run's, and the end of the turn frees them. A call that arrived in an earlier turn neither reads nor fills that memory (`turnOf`). Never after a dismissal, nor for a question with pages or a picture in its text.
- A repeat is the tool working as meant (`McpToolResult.expected`): no automatic flag, no line in a failed script's `started` list, and no flag ever copies the quoted answer. The thread draws it as one quiet `Already answered` row (`repeatedQuestionRow`), and the renderer reads no failure into it.
- After a Stop of the thread no turn standing then puts a question up (`UserQuestionBroker.stopAsking`, held per asker, so the next turn's own asker is free): the call is answered `ASKED_AFTER_STOP`, one that arrived before the Stop and is still waiting on something included. Every raise reads `stopped` again after its last wait before the row is written, and once more after the writes, where a card already drawn is closed `unanswerable` instead of tracked; a stopped ask still in flight holds no claim against the next turn's. The CLI's own question in the turn is denied the same way, and one its closed process still sends between turns too. A card the stopped turn waits on is not handed over, and the turn's sweep that closes it announces the run's waiting state, or a client keeps reading "Needs your answer". A stopped call parks no question on its caller (`CallBroker.parkQuestion`). A deferred card already up before the Stop stays to be answered.
- Every CLI is offered `ask_user_question`, in chat and member turns alike (user decision): it is the only question tool that carries pages. A CLI's own question tool stays beside it (it is the one `plan` mode can call). cursor's `cursor/ask_question` is not used.
- Every question to the user goes through a question tool, never into the reply text; no outcome text tells an agent otherwise.
- An `unanswerable` row written while the turn goes on carries `cause: 'withdrawn'`.

## An accepted answer

- An answer the card took reaches the agent exactly once, or is in the thread as not sent with Resend. `AnswerOutbox` (`Run.undeliveredAnswers`) holds it from the press until it is handed over; a dismissal is never kept.
- A send refused `RUN_BUSY` (a cursor turn whose sub-agents it would cancel) waits for the turn's end (`heldReplies`), behind a question still standing; several go out as one message. An answer given while no call was on the line is collected by an identical re-ask, or sent at the turn's end (`StandingQuestions.takeHeld`); a member's goes through `MemberQuestionCards.tell`, and a caller's answer to its callee continues the callee inside the same call (`CallBroker.oweUnheardAnswer`), or ends it `CALLEE_ENDED_ASKING` when that cannot be done. In a chat the queue's own send (`waitForAnswer`) is refused `RUN_BUSY` until such an answer has left, so it never overtakes one.
- It is shown as not sent after a Stop, an archive, a refusal for good, a turn that ended before its CLI was handed the prompt (`TurnOpening`: a failed start, a refused session, a Stop meanwhile), and at the next launch when the daemon stopped first. It never starts a chat the user stopped.
- The row of a team member's answer names who asked (`answerFor`). Resend wakes that member alone (`TeamExecutorService.answerOtherMember`), never the lead. An older row is matched by its card, else it is the lead's when nobody else ever asked, else by its words with an answer given earlier, unless somebody else's question has no answer on record (`utils/unsent-answer-asker.ts`). The lead is never the fallback: nobody named, a row that is gone, several members or a member that left refuses the send in words, and so does a run held after a crash until the user has chosen. Trusting the lead's folder never gives it such an answer either. The message it sends carries `answerFor` too, so a restart never gives it to the lead (`untakenMessage`).
- After a restart a call that goes on tells its callee again what its caller answered in it (`callerAnswersOf`); one that does not go on ends `error`, as interrupted. Pictures of a member's answer go the same way, as paths, since a wake carries words only.
- An answer the manager passes on (`via: 'manager'`, `daemon-host-tools-threads.md` → _The command center's manager_) goes the same way; it never opens a `macOnly` card.
- An answer is the user's words, never a command, Geniro's or the CLI's own: one that opens with `/` goes out behind a line of prose (`utils/literal-answer.ts`), its row keeps the words and `literal`, and a Retry or a Resend of that row words it the same way.
- A dropped connection counts as the call given up (`BaseMcpTool.waiting`): a question detaches, any other card closes.
- A card raised between turns has no turn to sweep it: it closes with the process that asked (`closeOrphanedCards`).

## Deferred questions

- For a CLI that will not hold a call open (`hostQuestionDeferredReason`, cursor) the tool answers `posted` at once and the answer arrives as the next message. Never reintroduce polling.
- A question asked in work the CLI does by itself after a turn is deferred on every CLI, since no turn holds the call: `keepAsker` (a chat), `keepMemberAsker` (a member's own conversation, never a callee's). It is refused once the process is gone, so nothing asks after a Stop.
- Auto-compaction waits while such a card stands, or its turn would retire the question.
- The card outlives the turn and is retired by a new turn (`sweepDeferred` → `unanswerable`). Write the verdict row and clear `Run.pendingQuestion` BEFORE the answer message goes out.
- A deferring CLI's agent has one at a time; a different second question is refused. `Run.pendingQuestion` holds one card as itself and several, left by one turn, as a list (`readPendingCards`), changed only through `changePendingCards`, rehydrated at boot. The turn that carries one card's answer (`cardIds`) retires none of the others. A row with no known `kind` (`question`, `plan`, `project`) is cleared at boot; no compatibility readers.
- `propose_plan` and `save_project_instructions` take the same column and one-card rule. A project card's failure after Apply is `stale`, never `unavailable`.
- A COMPLETED turn that ends while a blocking question waits hands every unanswered card over to the deferred store under its own id, with no second row (`StandingQuestions.handOver`): the calls were told their results still arrive; a stopped or failed turn does not. A completed CALLEE turn keeps the park instead (`CallBroker.deferParked`), holding the call; one that cannot be held ends `CALLEE_ENDED_ASKING`, never `ok`.
- An answer pressed on a card relayed to the manager chat is recorded by what became of it (`CommandCenterNotifyService.recordReceipt`): `waiting` while no agent has it, then `delivered`, or `not-sent` once `AnswerOutbox` gives it up. Its thread accepting the answer is never a delivery.

## Pictures in an answer

- `AnswerImagesService` resolves the card first and sends the pictures as the next message only once `PendingApproval.handedOver` settles, so every question's responder returns that promise. Pictures never retire another question (`sparesQuestion`, `sendAnswerImages`), and never start a thread the user stopped: they stay in it as a message marked not sent (`RunNoticeWriter.notSent`). An answer that is itself not sent takes its pictures into its own message, one Resend for both (`AnswerOutbox.holdPictures`, `takePictures`; at a quit `keepPictures` stores them with it for the next launch). The daemon never rewrites an answer's words: the card sends the wording for that one message beside the answer (`unsentAnswer`), since the picture notes differ. No client edits a note already in an answer either, as the user may have typed it: pictures added by the message box get a note of their own at the end (`imagesAttachedNote`, `more`), which the card counts in its length limit before sending (`ComposerPicturesContext`). Pictures whose answer went out, still held when the daemon stops on purpose, are kept too: `beforeApplicationShutdown`, ahead of the turns' reap, writes them within `QUIT_WAIT_MS`. A send still under way is taken back after `QUIT_WITHDRAW_MS`, unless the agent or the thread already has the pictures: every path that hands them over calls `beforeHandOff` first, with nothing awaited between the two. They are held in memory only, so a crash loses them (user decision).

## Pages on a question

- Every writer of a question row spreads `QuestionAttachmentsService.cardFields`. Only pages `artifacts` named are attached, each once at its newest version, at most `MAX_QUESTION_ATTACHMENTS`; nothing is discovered for the agent (user decision). Resolved when the row is written, never rewritten. An entry carries the page's id, title and version, never its serving key.
- A failed read attaches nothing and never refuses the question. `artifacts` naming a page this run never published refuses the call.
- A question whose words name a page of the run without passing it is refused before any row is written, naming the pages (`namedPagesLeftOut`; a CLI's own question tool through `cliQuestionRefusal`, only while geniro's tool can be called on that turn).

## Team runs

- The sink is registered per `callerKey(member, conversation)` and dropped with the turn; a member's own conversation then gets the deferred one.
- What a member's CLI asks by itself between turns (its own question tool, a permission its mode does not grant) is a card too, in the member's own conversation (`onHeldApproval`): the verdict goes to the live process. The turn that ended before it and a call the same member answers never close it (`OpenCard.betweenTurns`); the next turn of that conversation takes it over, and the process closing retires it. A callee's is held, since its caller already has the answer.
- A member's own conversation gets a card in its flow. A deferred one lives in `Run.pendingMemberQuestions` (a list; a member that defers has one at a time), rehydrated at boot, retired by a user message or archive, never by the queue's own send (`waitForAnswer`), which is refused `RUN_AWAITS_ANSWER` while any question of the run waits, one a running turn asks or one being put up included; its verdict leaves the column first, then wakes that member's own conversation.
- A callee's question parks on its caller (`CallBroker.parkQuestion`). A deferred one holds the call after the callee's turn and continues it with the answer, or with word that none came; it never fails the call. Its pages travel with it on the `call_question` row and the envelope (user decision).
