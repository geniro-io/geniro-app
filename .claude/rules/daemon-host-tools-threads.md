---
description: Host tools — messages between threads and their delivery, the command center's manager tools, a thread's last activity, host wakes
paths:
  - "apps/daemon/src/v1/command-center/**"
  - "apps/daemon/src/v1/agents/**/thread-inbox*"
  - "apps/daemon/src/v1/agents/**/command-center*.broker*"
  - "apps/daemon/src/v1/agents/**/host-wake*"
  - "apps/daemon/src/v1/agents/**/host-thread-message*"
  - "apps/daemon/src/v1/agents/**/host-command-center*"
  - "apps/daemon/src/v1/agents/**/thread-message-text*"
  - "apps/daemon/src/v1/agents/**/thread-list-cursor*"
  - "apps/daemon/src/v1/agents/**/run-activity*"
  - "apps/daemon/src/v1/teams/services/*-delivery*"
  - "apps/daemon/src/v1/mcp/tools/list-threads/**"
  - "apps/daemon/src/v1/mcp/tools/message-thread/**"
  - "apps/daemon/src/v1/mcp/tools/tell-threads/**"
  - "apps/daemon/src/v1/mcp/tools/note-thread/**"
  - "apps/daemon/src/v1/mcp/tools/start-thread/**"
  - "apps/daemon/src/v1/mcp/tools/read-command-center/**"
  - "apps/daemon/src/v1/mcp/tools/restore-threads/**"
  - "apps/daemon/src/v1/mcp/tools/search-chats/**"
  - "apps/daemon/src/v1/mcp/tools/thread-tools-offer*"
  - "apps/daemon/src/v1/plugins/**/plugin-items*"
---
# Host tools — thread messages, the command center and host wakes

## Messages between threads

- A wake opens its turn on the fixed `THREAD_WAKE_PROMPT` and never carries a message: the turn's drain does, so a message has one path into a prompt.
- Owed rows are released on `bus.allStatuses()`, not on a settled turn, because a thread working off-turn settles none.
- Agent text, and the sender's title and member name, reach a prompt only through `threadMessagesPrompt`'s fence, never `<geniro-note>`.
- The approval of `message_thread` and `list_threads` is the sender's ordinary card: neither may join `autoApproves` or the team memory arm, and nothing reads the receiver's mode. `tools/call` skips `isOffered`, so a tool must also refuse from the sender's run row. `claude` turns withhold `ListAgents` and refuse inbound cross-session messages.

## The command center's manager (`v1/command-center`)

- The manager never does work itself: every piece goes to a new thread in its project, or to an unfinished thread already on that very task, and it asks when several projects fit (user decisions).
- **A project's own chat** (`Run.editsProjectId`) reaches the threads of its project alone.
- **`answer_question`** (`AnswerForUserService`) gives a thread's open question the user's own words. The daemon holds only where the words came from and the card's shape. What they mean is the manager's to judge by its instructions: whether the act can be taken back, which question a bare yes answers, which option the thread recommends. Never a list of words, and no field or card the code forces in its place (user decision).- **`plugin_item`** (`PluginItemsService`) acts only with words the user wrote in this turn after the message. Which item and which message they name is the manager's to judge by its instructions, never the code's by words or numbers (user decision). Where the words only point it asks, with options that name the item. A button that asks first is the user's alone. It answers with a code and a number, never an item's words (`plugins-checks.md`).
- **A permission given ahead of time** (`tell_threads` with `permission`, `StandingPermissionsService`; user decisions): the agents read what the user's message allows. Geniro parses no words, answers no question under it and blocks nothing. Never a list of words, and never an answer made by the daemon. No second card asks the user to confirm. The manager alone may pass one on, never a project's chat.
  - Geniro attaches the user's message itself, whole, never a button's text, an agent's report or an answer to another thread's card. What is too long loses its oldest messages, never a part of one, and the words themselves say so.
  - Nothing may close a standing permission and leave its thread untold, since the reminder would go on, nor say that it is over before the thread's Geniro took the word, or its time ran out with no end asked (`machine-chats.md`). An end also goes straight into every open call of the thread (`CallBroker.tellOpenCalls`), since a lead waiting for an async call has no turn to pass it on in, and it always carries its time, so no report claims that nothing was merged after it. Leave to merge covers a beta or a build the merge publishes by itself; a production rollout or a stable release does not (user decision). A plain message to a thread still gives no consent.
- `start_thread` makes no board card unless the user asks for one in their own words (user decision). The start and start-failed routes, the manager's instructions and the notice readings are desktop only (`DesktopOnlyGuard`); dismissing, and taking one thread off a Start card, are open to paired devices.
- Where a thread works is settled when it is asked for and kept with the request (`location`, `Task.startRequestLocation`): the card shows it and the start takes it, so a project moved meanwhile, or a wait for a silent server, moves nothing.
- **One conclusion a group** (user decisions): the manager is woken once, when every thread of a group the user asked for is back, and only when two or more of them were let go.
- The manager's roster in `teamInstructions` stays byte-identical while its membership does not change: a finish must not rewrite the brief (user decision).
- A thread with a command started after its finish is not done (user decision).
- What a thread answers to a message the user sent from the manager's chat or the Inbox (`fromManager` on its row) reaches that chat once, also while the thread waits on its agents (user decision), and wakes nobody. A message typed in the thread itself never does.
  - Never a false answer (user decision): only the message the agent itself named with `record_outcome`'s `reply_to` is one. The name (`utils/manager-reply.ts`) goes out with the user's message, so nothing marked before the agent had it can carry it. Never a guess from a plain answer mark, a turn's end, timing or words: agents mark "passed it on" and news of other work too. Where nothing is named, nothing is shown.
- `finishKeyHash` (`utils/finish-key.ts`) is the one identity of a finish that the Done news, the Inbox and Hide share. A finish wakes the manager only for a `watch`ed thread, and a watch lasts one finish (user decision).
- Items waiting for review (memory, lessons, knowledge) are host rows written once per item, not owned cards: a standing card would keep the manager run `awaiting`.
- A share notice to the manager carries the place's name, never a link or key.

## Activity and order

- A thread's last activity is the creation time of its newest transcript row, read only through `utils/run-activity.ts`. Never date a thread by `Run.updatedAt`, which bookkeeping writes have moved.

## Host wakes (`services/host-wake.bus.ts`)

- The row that opens a host wake never carries a share's link: its prompt alone does.
