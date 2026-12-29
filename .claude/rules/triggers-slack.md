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
- Only the owner's own words reach the agent: never the other messages of a thread, never a file. Geniro writes only in the thread it was asked in.

## A chat from a message

- A trigger is a place (direct messages or one channel) with its project, agent or team, and permissions. A place has one trigger. Permissions stand on Ask unless the user picks another mode, a stored value that no longer parses included.
- One conversation is one chat: the first message starts it, a later one of the owner continues it, in a channel only with a mention. A message is stored before Slack is told it arrived, so what was not acknowledged comes again, and its own id makes the repeat nothing.
- **Late**: a message older than 10 minutes when it arrives, or still queued that long, never runs by itself. Geniro asks Run or Skip in its thread, once a message.
- The start is main's (`trigger-conductor.ts`), as a schedule's is, and shares `fire-start.ts` and `finished-fires.ts` with it: `POST /v1/triggers/due` claims, main cuts `worktrees/sched-msg-<uuid>`, the daemon starts the run. `msg-` in a fire id is what tells the two oracles apart. Main asks every 5 s while a source is set up, every 20 s otherwise.

## What is said back

- `TriggerRepliesService.bringUpToDate` compares what stands in the thread with what stands in Geniro and queues nothing, so what was missed while the source was away goes out when it is back.
- Allow and Deny are for one request alone (user decision): no standing permission is ever given from a messenger. Only a request the agent itself made (`PendingApproval.agentCall`) or a question it asked gets buttons; every other card, a hidden answer and a request that does not fit whole are answered in Geniro.
- A request is never cut. Characters that draw nothing or turn the text around are written out, a value of several lines stays quoted, and registered secrets are masked. A closed card keeps what was asked in one line above its outcome.
- What an agent writes cannot call anybody: `<!`, `<@` and `<#` are broken. Turns the user continues in Geniro are not told in Slack.

## The Slack app

- Every user has an app of their own, from the manifest link (`utils/slack-app.ts`): Geniro has no app, client secret or server (user decision). A scope added there needs every user to install again, so the check of the granted scopes names what is missing.
- Both tokens live in one Keychain item (service `geniro.slack`, account the connection's id), are registered for redaction before any use, and are in no response, row or log. The body's schema never checks their shape: a refused body is logged with its values.
- Nothing connects before the user pastes the tokens. The connection's row carries the profile's id, so a copied database opens none. Slack settings and every route are desktop only.
- The next socket opens before Slack closes the old one. A passing failure is tried again; a refused token, a switched off Socket Mode and two tokens of different apps stop with their reason on the page.
- **Disconnect** forgets the tokens, the owner, the places and the conversations. The chats stay.
- `GENIRO_SLACK_API_URL` names another Slack only with `GENIRO_STAND=1` and only on loopback. Specs and a stand talk to `slack/__tests__/fake-slack.ts`.
