---
description: Messages that start a team — a team's triggers, the owner gate, one thread per chat, late messages, and the user's own Slack app over Socket Mode
paths:
  - "apps/daemon/src/v1/triggers/**"
  - "apps/daemon/src/v1/slack/**"
  - "apps/ui/src/main/trigger-conductor.ts"
  - "apps/ui/src/main/fire-start.ts"
  - "apps/ui/src/renderer/slack/**"
  - "apps/ui/src/renderer/teams/team-triggers.tsx"
  - "apps/ui/src/renderer/teams/trigger-editor.tsx"
  - "apps/ui/src/renderer/teams/use-team-triggers.ts"
  - "apps/ui/src/renderer/settings/integrations.tsx"
---
# Triggers and Slack

`v1/triggers` knows no messenger: it holds the places, the owner, the conversations and what is said back, and speaks through a `TriggerPort` its source registers in `TriggerPorts`. `v1/slack` is the one source: everything that names Slack stays there. A second messenger is a second module, never a branch in `v1/triggers`.

## Who is heard

- One owner a source (user decision), bound by a one-time code of ten minutes sent to the bot in a direct message, never in a channel, and checked by member id and workspace.
- Messages and button presses pass the one check, `TriggerSendersService.admits`, before anything is stored or read. Anyone else is dropped without an answer, a row or a word in the log. A new way in goes through it.
- Whoever is judged and what their words then change are one step (`TriggerGate`, one at a time for a source): keeping a message, settling a press, taking a start, the last look before a message goes to the agent, and every change of the owner, the app or the connection. So nothing admitted before such a change is written after it. Whether the source still has a port is asked last of all, after every other read and right before the step that cannot be taken back. In the gate only the database and a waiting card are touched, never the source or an agent; work of one conversation may wait for the gate, never the gate for it.
- A port stands for one connection, and every post is checked against the port that stands now right before it is made: Disconnect, a new app or a dead token ends what was on its way.
- A new owner gets nothing of the old one's: the conversations and open cards are forgotten first, and so they are for another app's tokens. The event that carried the code is remembered, so its repeat is no message.
- Only the owner starts, steers, answers or stops anything. In a channel's thread the bot already works in, their reply counts without a mention (`InboundMessage.addressed` false); anywhere else a message that names nobody is dropped before anything of it is kept or said.
- **The rest of the thread is background** (user decision, against the recommendation: others could try to talk the agent into something). `TriggerPort.remarks` reads what stands there since `TriggerThread.readTo`, and `triggerPrompt` gives it with the owner's next message, each remark in a fence of a random tag (`randomFenceTag`), its author by the source's own id, with words that it is a quote and neither a request, a permission nor an answer. The name beside the id is the author's own text. A remark starts nothing by itself and is never kept as a message. What could not be read is said to the agent, and read again with the next message. Files are never passed on. Geniro writes only in the thread it was asked in.

## A chat from a message

- A trigger belongs to a team, and Slack is one kind of it (user decision): never to a saved agent, a bare CLI or a project's default. It is a place (direct messages or one channel) and the project the team works in, kept in the database, never in the team's file: the file's own `triggers` key only says who takes the first message. A place has one trigger.
- Which team runs is what its slug means in the project (`TeamOverlayService.teamHere`): `Trigger.runs` names it, and the page of either team shows the trigger; the question before either is deleted or moved names it too. Where a message would start no team, `runs` is null and `problem` says why. A team of one project has triggers in that project alone. A trigger whose team's file is gone is listed nowhere, its place is free, and the conversations it opened take nothing more.
- The team works with its own permissions, as a scheduled run does (user decision): nothing about them is asked or changed for a message, and the trigger's window says that agents set to work without asking act on it without confirmation.
- A place switched off or deleted takes nothing: no start, no reply and no press in the conversations it opened. The chats stay in Geniro.
- Nothing is handed out, started or passed on while the source has no port in this process, so a queue in a copied database starts nothing. A first connection forgets what the database held.
- A conversation belongs to the trigger that opened it (`TriggerThread.triggerId`), not to whatever stands at its place later.
- One conversation is one chat: while its start is being made no second one is handed out or taken, the first message starts it, a later one of the owner continues it. A message is stored before Slack is told it arrived, so what was not acknowledged comes again, and its own id makes the repeat nothing.
- **Late**: a message older than 10 minutes never runs by itself, judged where it arrives and again at the hand-out, the start and the passing on. Geniro asks Run or Skip in its thread; the press is kept with its time (`approvedAt`) and counts for ten minutes more. Each time a message grows old again it is asked about again, and a question that did not get through is asked once more.
- The run's id is kept with the message before the run is made, so a restart between the two finds the chat instead of asking to start another. A chat found without its first words is given them, and where it stopped is not told. One that has them may have worked: the thread says that how far it got is not known, and nothing is sent again. A team held after a crash says so once in its thread, and the owner's reply there goes on with it.
- A start keeps the project and folder it was handed out with and is refused once either changed: main's worktree is then of the wrong repository.
- A reply is an answer only to the question card that stood open when it arrived (`TriggerMessage.cardId`) and only when it was written after the card, by the source's own clock (`TriggerCard.writtenAt`). Any other message waits for the question to be over.
- An answer is given first and the card closed after it, so a stop between the two leaves a question that still waits answerable: its card is written again. A reply whose words the chat already has as that answer is not sent again; equal words prove nothing of where the answer was given, so they never count as given here.
- A chat goes on from Slack only in the folder it was started in. Once that folder is gone the thread says to go on in Geniro; a project without git has no copies and its chats work in the folder itself, as schedules do.
- The start is main's (`trigger-conductor.ts`), as a schedule's is, and shares `fire-start.ts` and `finished-fires.ts` with it: `POST /v1/triggers/due` claims, main cuts `worktrees/sched-msg-<uuid>`, the daemon starts the run. `msg-` in a fire id is what tells the two oracles apart. Main asks every 5 s while a source is set up, every 20 s otherwise.

## What is said back

The algorithm is Claude Tag's (user decision): a sign of work, the agent's own steps, one answer. Nothing else of Geniro's or the agent's is written while it works.

- **The answer is the turn's last message alone.** `TriggerRepliesService.bringUpToDate` compares what stands in the thread with the chat's own rows and queues nothing: every turn end since `repliedSeq` is told in order, so what was missed while the source was away goes out when it is back. What one message of the source has no room for goes on in the next, and nothing is cut. A short answer given mid-work is the same row as a note on the work, so neither is told; instead every message handed on opens with a `<geniro-note>` that only the last message is posted and has to answer all that was asked there (`utils/trigger-prompt.ts`). The chat keeps the owner's words alone (`storedPrompt`, `storedText`).
- A message the agent's turn gave back unread (`unsentMessages`) is named in the thread, once.
- **The sign of work** (`TriggerPresenceService`): `working` while a message waits or a turn somebody there waits for runs, `waiting` while a card or a late message stands, else `idle`. Slack's own is `agents.sessions.setStatus`; it goes out after an hour, so it is set again every 30 minutes. It is read off the database anew each time and has a chain of its own, so it never holds up an answer. Where Slack refuses it (a workspace without the feature), one message of Geniro's stands in, with the state, the steps and a Stop, and goes with the answer.
- **Marks**: 👀 on each of the owner's messages from the moment it is kept until its turn is told; 👍 in its place once `message_read` says the agent at work has it. A refused reaction is not tried again.
- **Steps**: the lead's own `task_list` rows of this turn, by their names alone, in one message edited no oftener than every three seconds. No list, no message. Drawn as text: a plan block takes no step that has not begun, and a stream closes after ten minutes.
- **Stop** (`agent_session_stopped`, or the stand-in's button), the owner's alone: what waits is dropped, the run is cancelled, a start on its way is cancelled once made, and the thread says at once who stopped it (`stoppedBy`), so the cancelled end is not told again. The next message goes on with the same chat. A turn begun in Geniro is not stopped from there.
- At least once, never exactly once: a message whose answer was lost is written again. A card is stored before it is written and keeps its id, so the buttons of either copy work. A press is acknowledged only after it counted.
- A turn is told in Slack only when all the user said to it was said there: every message, and every question answered in words, one only Geniro can show included. That is judged by what this module kept (`trigger_messages`, `TriggerCard.answeredHere`), never by how a row is numbered. An answer whose origin nobody noted counts as given in Geniro, and one line says that what came next is not shown. Allow and Deny hold no words; a secret answer does, though its row shows none. A turn nobody wrote to goes by the one before it. A turn begun in Geniro is never joined from Slack: what is passed on to a chat seen idle asks for a turn of its own (`ownTurn`), a team's included.
- What cannot be said does not hold up what was asked: messages still go to the chat. A refusal of Slack's shows on the page; one that says the token is dead ends the connection.
- Allow and Deny are for one request alone (user decision): no standing permission is ever given from a messenger. Only a request the agent itself made (`PendingApproval.agentCall`) or a question it asked gets buttons; every other card, a hidden answer and a request that does not fit whole are answered in Geniro.
- A request is never cut. Characters that draw nothing or turn the text around are written out, a value of several lines stays quoted, and registered secrets are masked in everything written (`maskedView` in `SlackPort`), before it is cut. A question whose choices would read otherwise when masked is answered in Geniro. A closed card keeps what was asked in one line above its outcome.
- What an agent writes cannot call anybody: `<!`, `<@` and `<#` are broken.

## The Slack app

- Every user has an app of their own, from the manifest link (`utils/slack-app.ts`): Geniro has no app, client secret or server (user decision). It is declared as an agent (`agent_view`), which is what gives it Slack's sign of work and Stop; its Tasks tab is off. In a channel the same mention comes as `app_mention` and as `message.channels` / `message.groups`, under one `externalId`. A scope added there needs every user to install again, so the check of the granted scopes names what is missing.
- Both tokens live in one Keychain item (service `geniro.slack`, account the connection's id), are registered for redaction before any use, and are in no response, row or log. A refused body is answered and logged without its values (`hidesInput` on the DTO). The item also holds whose the tokens are, and is the truth: the connection's row, and the conversations of another bot, follow it before anything is opened (`adopt`), after a stop between the two as well. A first connect that fails leaves no row.
- Nothing connects before the user pastes the tokens. The connection's row carries the profile's id, so a copied database opens none. The connection is app-level, in Settings → Integrations, where another service would be one more group; the triggers are on each team's page. Both are the Mac's alone, their routes too: a phone's Triggers row reads "On your Mac" and opens nothing. While Slack is not connected, no page says that a message starts a team: what is set up reads as set up and not working (`NOTHING_STARTS`).
- Once Slack asks to wait, nothing is written there before that time (`SlackPort.waitUntil`).
- A start the Keychain did not answer reads as `offline`, says so and is tried again by itself; only tokens that are gone or refused ask for new ones. The next socket opens before Slack closes the old one. A passing failure is tried again; a refused token, a switched off Socket Mode and two tokens of different apps stop with their reason on the page.
- **Disconnect** forgets the tokens, the owner, every team's triggers and the conversations, and its question says so. The chats stay. A refused token removes nothing.
- `GENIRO_SLACK_API_URL` names another Slack only with `GENIRO_STAND=1` and only on loopback. Specs and a stand talk to `slack/__tests__/fake-slack.ts`.
