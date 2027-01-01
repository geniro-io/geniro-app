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
---
# Host tools — thread messages, the command center and host wakes

## Messages between threads

- `ThreadInboxService` writes the row first (`thread_messages`), under per-target limits; `ThreadDeliveryService` routes it: **joined** into a running turn whose CLI takes a message without interrupting it, **woken** by a turn on the fixed `THREAD_WAKE_PROMPT` whose drain carries the text (a wake never carries a message, so a message has one path into a prompt), or **waiting** with its reason until the next turn. A turn parked on the user's own question takes nothing.
- `THREAD_JOINS_PER_HOUR`, `THREAD_WAKES_PER_HOUR` and the cold-and-large check (a thread whose large prompt cache has expired is not woken: the message waits) hold back agents, not the user: Deliver now passes them, but not a stopped, failed or never-started thread or a question card.
- Owed rows are released on `bus.allStatuses()`, not on a settled turn, because a thread working off-turn settles none; also on the lead's own turn end and once at boot. A joined message is marked delivered BEFORE it is written, so a `follow_up_dropped` finds its row: it goes back to waiting and is routed again, never shown as Not sent.
- Agent text, and the sender's title and member name, reach a prompt only through `threadMessagesPrompt`'s fence, never `<geniro-note>`.
- The approval is the sender's ordinary card: neither tool may join `autoApproves` or the team memory arm, and nothing reads the receiver's mode. `tools/call` skips `isOffered`, so the tools also refuse from the sender's run row. `claude` turns withhold `ListAgents` and refuse inbound cross-session messages.

## The command center's manager (`v1/command-center`)

- The manager never does work itself: every piece goes to a new thread in its project, or to an unfinished thread already on that very task, and it asks when several projects fit (user decisions); that rule leads its brief. It reaches threads through its own tools only, each offered while `CommandCenterBroker` holds its turn and refused from any other run by the row; `list_threads` and `message_thread` are withheld from it.
- **A project's own chat** (`Run.editsProjectId`) is offered four of them, `read_command_center`, `tell_threads`, `start_thread` and `answer_question` (`canReachThreads` against `canManage`), for the threads of its project alone: a thread or a start of another project is refused `OTHER_PROJECT`. Its handles are its own roster's, so a read is built from the asker's roster, never from the whole board. Its words count as the user's (`speaksForUser`): they lower a flag and wake a failed thread. It hears only replies to its own messages; questions, finishes and notices go to the manager alone, so it is offered no `watch`.
- A name that is ambiguous or unknown refuses the whole call with candidates, and nothing is sent, archived or restored. Archive and restore are the sidebar's own, never a delete; restore starts no turn.
- `tell_threads`, `note_thread`, `start_thread`, `read_command_center`, `answer_question`, `add_todo` and `close_todo` are auto-approved in the manager's chat only (the four a project's chat has, there too); `archive_threads` and `restore_threads` follow its approval mode.
- **`answer_question`** (`AnswerForUserService`) gives a thread's open question the user's own words through `ApprovalRegistry.resolve` with `via: 'manager'`, stored with `userWords` on the answer's row. The daemon, not the model, decides: it sends nothing for a closed question (`QUESTION_CLOSED`), a permission, a secret or a `macOnly` card (`ONLY_USER`), words the user did not write in this turn after the question was asked (`NOT_USERS_WORDS`), an incomplete or unknown choice (`INVALID_ANSWER`), and an irreversible answer, a bare yes beside a second open question or words already used for another one (`ASK_FIRST`), until the user confirmed on the manager's own card naming the thread. A user's press time counts, never the time its message was stored.
- **`plugin_item`** (`PluginItemsService`) presses a button of a plugin's message, or raises the Start card, for the item the user named in this turn: the call quotes their words, which must stand in what they wrote after the message and name its number (as a figure, a range or an ordinal), else `NOT_USERS_WORDS`. One item is no exception: words that only point ("this is not needed") cannot be told from words about something else, so the manager asks, with options that name the item, and the option picked is the user's word, said when the question was asked, so it never names an item that came while it waited. Only Start on a single item needs no number: its card asks. A button that asks first is the user's alone. It is offered to the manager only, auto-approved there, and answers with a code and a number, never an item's words (`plugins.md` → _A check_).
- **The user's items** (`user_items`): the manager closes only those it made; one the user ticked off is not added again for 24 hours; New chat deletes none.
- `start_thread` makes no board card unless the user asks for one in their own words (user decision). It says who will do the work before anything is asked (`StartWorkerService`: the agent or team named, else the project's own), and refuses with a code instead of raising a card for a worker that is unknown, ambiguous or cannot start. Electron main's conductor starts it; the folder is read off the project, never the body. The start and start-failed routes, the manager's instructions and the notice readings are desktop only (`DesktopOnlyGuard`); dismissing, and taking one thread off a Start card, are open to paired devices.
- **One request is one group** (`command_center_start_groups`, `CommandCenterStartGroupsService`): everything one turn asks to start stands on one card, raised when that turn ends and kept through a restart. Start, Not now and the cross beside a thread start no turn; the next turn is told what came of them. Where a thread works is settled when it is asked for and kept with the request (`location`, `Task.startRequestLocation`): the card shows it and the start takes it, so a project moved meanwhile, or a wait for a silent server, moves nothing. A note typed on the card is the user's own message, without `byGeniro`: it proves what they said.
- **One conclusion a group** (user decisions): the manager is woken once, when every thread of a group the user asked for is back, and only when two or more of them were let go; a single one says it all in its row, and a failed start wakes nobody but a project's own chat. The reports travel in the note of whichever turn comes first, and a group counts as told only by the row that opened that turn (`toldSeq`), so neither a restart nor a message of the user's tells it twice. A turn Geniro opened that was given such reports, by this wake or another, starts nothing by itself, not even in `auto`; one the user's message opened may.
- The manager's chat has no `call_agent`: an agent the user names is started as a thread.
- The roster is synced before each manager turn and written as `teamInstructions`, byte-identical while its membership does not change: a finish must not rewrite the brief (user decision). The per-turn status table rides the prompt.
- The board's active set is every thread not archived, finished ones included. `managerAwaiting` is what the manager itself waits for, without the questions it relays. A thread with a monitor out is never done; nor is one with a command started after its finish (user decision).
- What the manager hears (`CommandCenterNotifyService`): a change of column never wakes it. A finish is one Done row, once per finish, which the manager's chat draws in the thread's own row when it started it (`finishKeyHash`, `utils/finish-key.ts`, the one identity the Done news, the Inbox and Hide share), carrying the thread's report from `ThreadAnswerService`; a failure is one row. It wakes the manager only for a `watch`ed thread, and a watch lasts one finish (user decision). A `tell_threads` send makes the thread's next finish news again. A finish or a Settings notice counts as told only once its row was written; else the next reading tries again. A finish while the daemon was down is shown at the first reading, without a wake unless watched. What the chat was already told is read from its own rows, so an upgrade or a restart never repeats a finish.
- A roster thread's open questions are relayed as owned cards whose answer goes through `ApprovalRegistry.resolve`, never waking the manager; a relay whose request was answered elsewhere takes that verdict (`PendingApproval.given`), so no device offers its own unsent answer to it again, one that closed with no answer is retired, a secret answer is never written into the manager's chat, and a restart never draws a second card for one question. A relay of a `macOnly` card is itself `macOnly` (`cardWaitsForMac` reads through it): the relay answers the thread's card as the Mac.
- Items waiting for review (memory, lessons, knowledge) are host rows written once per item, not owned cards: a standing card would keep the manager run `awaiting`.
- Settings notices (`CommandCenterNoticesService`, `utils/notice-plan.ts`): at most one open per key; a kind listed with no items closes its notice, a kind left out or `unsettled` leaves it. A share notice carries the place's name, never a link or key. Dismissals only move forward and survive an archive.
- A reply the manager asked for (`expect_reply`) routes once past the join and wake budgets, never past a cold and large thread.

## Activity and order

- A thread's last activity is the creation time of its newest transcript row, read only through `utils/run-activity.ts`. Never date a thread by `Run.updatedAt`, which bookkeeping writes have moved.
- Its place in the chat list is its last BUMP (`utils/run-bump.ts`, the one list of rows): a user's message, a turn of its own ending, a question or its answer, never output, so two working threads keep their places.

## Host wakes (`services/host-wake.bus.ts`)

- Something geniro did for an agent outside its turn wakes it like a monitor's output, on its own deliveries: held while a turn runs or a card waits, sent after listen, retried a bounded number of times, then a run-level warning. Its settle is news.
- The thread's Stop, also one pressed while a wake is being sent, and an archive end the attempts: nothing starts the agent again. What cannot be delivered becomes a note for the conversation's next turn (`oweKeyNote`), and the wake is settled only once that note was kept: one refused at shutdown stays owed for the next boot, and one with `note: null` calls `onDropped`. A callee conversation is refused: only a monitor reopens a held call. A wake with `note: null` leaves memory unsettled because a durable row holds the debt. `withdrawn()` and `stale()` drop one unsent; `reopens: true` is a press of the user's and continues a run no pass drives. A pull request's news is one (`daemon-pull-requests.md` → _Following_): its row lets the daemon tell news it still owes from news already told.
- The opening row is a `HostRowWire`; its prompt alone carries a share's link.
