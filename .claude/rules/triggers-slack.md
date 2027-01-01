---
description: Messages that start a team — a team's triggers, the owner gate, one thread per chat, late messages, what is said back
paths:
  - "apps/daemon/src/v1/triggers/**"
  - "apps/ui/src/main/trigger-conductor*"
  - "apps/ui/src/main/fire-start*"
  - "apps/ui/src/renderer/teams/team-triggers*"
  - "apps/ui/src/renderer/teams/trigger-editor*"
  - "apps/ui/src/renderer/teams/use-team-triggers*"
  - "apps/daemon/src/v1/slack/**"
---

# Triggers and Slack

`v1/triggers` knows no messenger: it speaks through the `TriggerPort` its source registers, and everything that names Slack stays in `v1/slack` (`slack-setup.md`). A second messenger is a second module, never a branch in `v1/triggers`.

## Who is heard

- One owner a source (user decision), checked by member id and workspace. Where Slack's own tool or a company's app made the app, the owner is who Slack says signed in (user decision).
- Messages and button presses pass the one check, `TriggerSendersService.admits`, before anything is stored or read, and a new way in goes through it. Anyone else is dropped without an answer, a row or a word in the log.
- Whoever is judged and what their words then change are one step (`TriggerGate`, one at a time for a source): keeping a message, settling a press, taking a start, the last look before a message goes to the agent, and every change of the owner, the app or the connection. Nothing admitted before such a change is written after it. Whether the source still has a port is asked last of all, right before the step that cannot be taken back. In the gate only the database and a waiting card are touched, never the source or an agent; work of one conversation may wait for the gate, never the gate for it.
- **The rest of the thread is background** (user decision, against the recommendation: others could try to talk the agent into something). It reaches the agent with the owner's next message as quotes, each in a fence of a random tag, with words that it is neither a request, a permission nor an answer. Files in a thread are never passed on. Geniro writes only in the thread it was asked in.

## A chat from a message

- A trigger belongs to a team, and Slack is one kind of it (user decision): never to a saved agent, a bare CLI or a project's default. It is kept in the database, never in the team's file: the file's own `triggers` key only says who takes the first message.
- The question before a team with a Slack trigger is deleted never names the channel: a phone reads it too.
- The team works with its own permissions, as a scheduled run does (user decision): nothing about them is asked or changed for a message, and the trigger's window says that agents set to work without asking act on it without confirmation.
- The team works on this Mac: a team has no place of its own, and a server is picked for one chat alone (`machine-chats.md`). Slack is connected on a Mac, never on a server of the user's.
- Switching a place off or deleting it keeps its chats in Geniro.
- `msg-` in a fire id is what tells a message's start from a schedule's.

## What is said back

The algorithm is Claude Tag's (user decision): a sign of work, the agent's own steps, one answer. Nothing else of Geniro's or the agent's is written while it works.

- Steps are drawn as text: Slack's plan block takes no step that has not begun, and its stream closes after ten minutes.
- Allow and Deny are for one request alone (user decision): no standing permission is ever given from a messenger.
- A request is never cut: one that does not fit whole is answered in Geniro.
- What an agent writes cannot call anybody: `<!`, `<@` and `<#` are broken.
