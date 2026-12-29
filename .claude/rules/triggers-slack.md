---
description: Messages that start chats — triggers, the owner gate, one thread per chat, late messages, and the user's own Slack app over Socket Mode
paths:
  - "apps/daemon/src/v1/triggers/**"
  - "apps/daemon/src/v1/slack/**"
  - "apps/ui/src/main/trigger-conductor.ts"
  - "apps/ui/src/main/fire-start.ts"
  - "apps/ui/src/renderer/slack/**"
  - "apps/ui/src/renderer/settings/slack.tsx"
---
# Triggers and Slack

`v1/triggers` knows no messenger: it holds the places, the owner, the conversations and what is said back, and speaks through a `TriggerPort` its source registers in `TriggerPorts`. `v1/slack` is the one source: everything that names Slack stays there. A second messenger is a second module, never a branch in `v1/triggers`.

## Who is heard

- One owner a source (user decision), bound by a one-time code of ten minutes sent to the bot in a direct message, never in a channel, and checked by member id and workspace.
- Messages and button presses pass the one check, `TriggerSendersService.admits`, before anything is stored or read. Anyone else is dropped without an answer, a row or a word in the log. A new way in goes through it.
- A new owner gets nothing of the old one's: the conversations and open cards are forgotten first, and so they are for another app's tokens. The event that carried the code is remembered, so its repeat is no message.
- Only the owner's own words reach the agent: never the other messages of a thread, never a file. Geniro writes only in the thread it was asked in.

## A chat from a message

- A trigger is a place (direct messages or one channel) with its project, agent or team, and permissions. A place has one trigger. Permissions stand on Ask unless the user picks another mode, a stored value that no longer parses included.
- A place switched off or deleted takes nothing: no start, no reply and no press in the conversations it opened. The chats stay in Geniro.
- Nothing is handed out, started or passed on while the source has no port in this process, so a queue in a copied database starts nothing. A first connection forgets what the database held.
- One conversation is one chat: the first message starts it, a later one of the owner continues it, in a channel only with a mention. A message is stored before Slack is told it arrived, so what was not acknowledged comes again, and its own id makes the repeat nothing.
- **Late**: a message older than 10 minutes never runs by itself, judged where it arrives and again at the hand-out, the start and the passing on. Geniro asks Run or Skip in its thread; the press is kept with its time (`approvedAt`) and counts for ten minutes more.
- The run's id is kept with the message before the run is made, so a restart between the two finds the chat instead of asking to start another.
- A start keeps the project and folder it was handed out with and is refused once either changed: main's worktree is then of the wrong repository.
- A reply is an answer only to the question card that stood open when it arrived (`TriggerMessage.cardId`). Any other message waits for the question to be over.
- A chat goes on from Slack only in the folder it was started in. Once that folder is gone the thread says to go on in Geniro; a project without git has no copies and its chats work in the folder itself, as schedules do.
- The start is main's (`trigger-conductor.ts`), as a schedule's is, and shares `fire-start.ts` and `finished-fires.ts` with it: `POST /v1/triggers/due` claims, main cuts `worktrees/sched-msg-<uuid>`, the daemon starts the run. `msg-` in a fire id is what tells the two oracles apart. Main asks every 5 s while a source is set up, every 20 s otherwise.

## What is said back

- `TriggerRepliesService.bringUpToDate` compares what stands in the thread with the chat's own rows and queues nothing: every turn end since `repliedSeq` is told in order, so what was missed while the source was away goes out when it is back. Messages the agent took at once can all be answered before the first of their turns ends: those answers are told together, never as a turn that said nothing.
- At least once, never exactly once: a message whose answer was lost is written again. A card is stored before it is written and keeps its id, so the buttons of either copy work. A press is acknowledged only after it counted.
- A turn is told in Slack only when every message the user wrote to it came from Slack, read off the rows (`clientMessageId`); a turn nobody wrote to goes by the one before it. A turn begun in Geniro is never joined from Slack.
- What cannot be said does not hold up what was asked: messages still go to the chat. A refusal of Slack's shows on the page; one that says the token is dead ends the connection.
- Allow and Deny are for one request alone (user decision): no standing permission is ever given from a messenger. Only a request the agent itself made (`PendingApproval.agentCall`) or a question it asked gets buttons; every other card, a hidden answer and a request that does not fit whole are answered in Geniro.
- A request is never cut. Characters that draw nothing or turn the text around are written out, a value of several lines stays quoted, and registered secrets are masked in everything written (`maskedView` in `SlackPort`), before it is cut. A question whose choices would read otherwise when masked is answered in Geniro. A closed card keeps what was asked in one line above its outcome.
- What an agent writes cannot call anybody: `<!`, `<@` and `<#` are broken.

## The Slack app

- Every user has an app of their own, from the manifest link (`utils/slack-app.ts`): Geniro has no app, client secret or server (user decision). A scope added there needs every user to install again, so the check of the granted scopes names what is missing.
- Both tokens live in one Keychain item (service `geniro.slack`, account the connection's id), are registered for redaction before any use, and are in no response, row or log. A refused body is answered and logged without its values (`hidesInput` on the DTO). The row is written before the Keychain item and put back when that fails, so a failed connect changes nothing.
- Nothing connects before the user pastes the tokens. The connection's row carries the profile's id, so a copied database opens none. Slack settings and every route are desktop only.
- The next socket opens before Slack closes the old one. A passing failure is tried again; a refused token, a switched off Socket Mode and two tokens of different apps stop with their reason on the page.
- **Disconnect** forgets the tokens, the owner, the places and the conversations. The chats stay.
- `GENIRO_SLACK_API_URL` names another Slack only with `GENIRO_STAND=1` and only on loopback. Specs and a stand talk to `slack/__tests__/fake-slack.ts`.
