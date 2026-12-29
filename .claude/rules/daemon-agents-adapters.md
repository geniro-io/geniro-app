---
description: Agent adapters — static CLI facts, the first-prompt MCP gate, kept sessions, run-teardown of CLI transcripts
paths:
  - "apps/daemon/src/v1/agents/adapters/**"
  - "apps/daemon/src/v1/agents/**/agent-adapter*"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/v1/agents/**/session-*"
  - "apps/daemon/src/v1/agents/**/run-teardown*"
  - "apps/daemon/src/v1/teams/utils/parallelism*"
---
# Agents: adapters

Static CLI facts and the base class: `agent-adapters.md`. codex: `codex-adapter.md`. cursor: `daemon-cursor-acp.md`.

## claude

- **First-prompt MCP gate** (`TurnDriver.awaitPromptReady`): a process's first prompt waits on `mcp_status` until two identical readings show nothing `pending`, under the silence, stall and ceiling limits of the `CLAUDE_MCP_READY_*` constants. Read `mcpServers`, not `servers`; only `pending` blocks. A cancel during the hold drops the prompt; a throwing gate sends it anyway.
  - The "still starting" notice leaves out only servers the registry confirms are copies of a connected Geniro server of the turn. Names are compared as they are, never by slug.
- A process that resumes nothing is spawned with `--session-id <uuid>`, announced as `session_assigned` before the first prompt.
- `sessionResumable` answers from what each CLI saved, since none keeps a prompt it was killed within seconds of. A reading with no answer keeps `resumable`. `sessionHoldsMessage` answers whether a session holds one user message, by its id alone (`AgentTurnInput.messageId`, the user's row: claude's `uuid`, codex's `clientUserMessageId`); a CLI that keeps no id (Cursor, Grok) proves nothing. Never compare words or pictures for it: repeats, imports and re-encoded pictures all look alike.
- `reload_skills` is sent only by the command-list probe, never on a live chat.
- The CLI's note to the model on a stopped call is replaced with `CLAUDE_STOPPED_CALL_RESULT`; a refusal carrying the user's words stays as written.
- A CLI that refuses to start a turn for a cause that passes, before the prompt reached the model, stamps `startRefused` on its `error` event. `AgentSessionRegistry.startTurn` then starts the same turn again after each of `REFUSED_START_RETRY_DELAYS_MS`, telling each pause as a notice. The last refusal is the turn's error with Retry, and never a start without Code Mode, which the CLI makes permanent (user decision); the pool's side is `daemon-team-calls.md` → _Agent pool_. claude's is a Code Mode session resumed while the organization's policy cannot be read (`code_mode_refusal` ending in `admin_unread`).
- Every AskUserQuestion answer goes on `response` and per question on `answers` (`withResponse`); no caller picks the field. Every claude driver path wires both halves of `ClaudeQuestionLeadIn` / `withNotice`.
- **The answer to a mid-turn message** (`ClaudeMidTurnAnswer`): words before a tool call can come back as a "progress update", a summary in a `thinking` block. After the CLI took a message of the user's, the first one becomes a `text` event; every other stays `reasoning`. It is told by the API's facts alone: it follows the reasoning block of the same message, or its message counts `thinking_tokens: 0`; never by its language or wording. Every claude driver path wires it.
- **Plugins that answer for the user** (`CLAUDE_ANSWERING_PLUGINS`): their `PermissionRequest` hook races Geniro's card and the first answer wins, so every claude turn runs with them off (`enabledPlugins` in `--settings`), never through the user's files. A one-off request (`askPlain`) has every hook off.
  - The list names plugins; never recognise one by what its hooks look like: a long time-out does not tell an app's window from a hook meant to deny. Add one only after reading that it brings nothing else a user relies on.
  - `answeringPluginsOn` reads the settings in the CLI's measured order, for the notice only to be true. "Plugin off" is told once on this Mac (`oncePerInstall`, `<userData>/shown-notices`), only for a plugin the profile holds and never by a hidden lessons turn; before the server listens, `RunNoticeWriter.rememberShown` saves what rows already told (`AdapterConfig.installNoticeIds`) so no clean-up deletes it first, and a failure there only logs; when the CLI still loaded it, a warning instead, once per run (`oncePerRun`).
- Lapsed-account markers are evidence-gated (`[]` until observed).

## Text beside a prompt

`AgentTurnInput.promptAside` is never put inside the prompt, so a slash command keeps its arguments: claude takes it as a document block BEFORE the text block (its CLI reads a command only from the last block), codex as a text item before the words, ACP as a `resource` block after the text, to an agent that advertises `embeddedContext` or is known to read one anyway (cursor).

## Kept sessions (`agent-session.registry`)

- One kept CLI process per run key, separate from `ProcessRegistry` (turns). It must subscribe to `session.closed`: a dead session is not idle.
- Idle window and ceiling are the user's (`Settings.keptSessionIdleMinutes`, `keptSessionLimit`), pushed through the desktop-only `PUT /v1/agents/sessions/config`, in memory only; defaults `SESSION_IDLE_MS` and `sessionCeilingFor`. One window for every run. A changed window re-times waiting entries on awake time. The idle close re-arms instead while the process stands on an unanswered card or a command of it runs: the CLI reads a close under a card as a refusal, and the run ends failed. `teams/utils/parallelism.ts` stays on the automatic curve.
- Eviction never takes a turn in flight, a parked card, an entry with off-turn activity within `OFF_TURN_ACTIVE_MS`, one with a command still running, or a chat's or member's own conversation used within `RECENTLY_USED_MS`; with nothing else to close it goes over the ceiling. What was not used within that time goes first, callees before own conversations, then recently used callees, least recently used first in each. `OFF_TURN_ACTIVE_MS` must equal `DELEGATE_ROW_LEASE_MS`.
- Off-turn events refresh the idle timer, never arm it.
- The idle close and a finished card's close (`closeFinishedRun`) are graceful: stdin, then SIGTERM to the group, then SIGKILL. Eviction, staleness, teardown and shutdown are immediate, a teardown or shutdown also for a process whose graceful close is still under way, and shutdown waits for it to exit. A closing process stays in `processRoots` until it exits. `closeFinishedRun` closes nothing while any turn of the run is in flight.
- A close that interrupted work writes one row (`noteInterruptedSession`). One that stopped detached commands also owes the next prompt-carrying turn a `warning` row and a `<geniro-note>` naming them (`utils/session-replacement-notes.ts`). A teardown, a finished card's close and shutdown owe neither, and a finished card's close never counts as interrupted work.

## Harvests, metrics, titles

- The MCP harvest is age-bounded; the skill harvest is keyed `(agent, cwd, configDir)`: the profile is the account. The MCP listing's cache key includes `configDir` and its read is single-flight, since it launches the user's servers.
- `chat-metrics` composes only; each adapter answers from its own `UsageReadChannel`.
- `chat-title` writes a title only while it is still exactly what this service derived (a manual rename is permanent) and checks ownership before any spawn. Never ask cursor for a title. A title a CLI is asked for is an `askPlain` request on `oneOffModel`, at most `CHAT_TITLE_UPGRADE_TURNS` times a run, failed asks included.
- `askPlain` is the one route for a one-off request (a title, a question about memory, a suggested reply): a one-shot turn on Geniro's own system prompt: no tools (codex has no switch for all of them: `CODEX_PLAIN_ASK_ARGS` turns off each that has one, sub-agents, goals and questions to the user included; when changing it, check the request with a model of codex's own catalog, since an unknown or Ollama model hides the tools the catalog adds), no hooks, no saved session, no personal instructions (codex has no key that drops the profile's `AGENTS.md`, so macOS refuses it that one read, `AgentCommandOptions.unreadable`; never copy or move the login instead), and it answers its usage, which the caller files (`publishAskSpend`). Its model is always named: a blank one asks nothing, never a default; a caller with no choice of the user's names `oneOffModel`. Words of a thread go into a suggested reply through `ThreadExcerptService`, which masks secrets and leaves out steps, output, files and secret answers; into a title, the opening, the first reply and the latest exchange, cut by `titlePrompt`.
- `runStep` and `readStepServers` are the one route for a plugin's agent step: a one-shot process held to the MCP tools it names, with a JSON answer and nothing of the user's settings, hooks, rules or saved sessions. A CLI that cannot be held to that names why in `agentStepUnavailableReason`; only claude can today. The servers' lists are read before the model is asked, and the tools the CLI's first line offers are checked against the step's. Measured on claude 2.1.354 (`CLAUDE_STEP_ARGS`): check again when its flags change.
- Nothing in `utils/` is named after a CLI. `CliSession.ask` stays additive: control replies and events never consume each other's lines.

## Run teardown

- `run-teardown` is the ONE delete teardown, shared by chat and team delete. It cancels, waits for the run's last write (a row written after the purge can never be reached or deleted again), then purges with the soft-delete filter off, and announces `runDeleted` last. It never touches the tables `storage-split.md` exempts.
- Only an ARCHIVED run's own CLI transcripts are deleted with it (`session-transcripts.service.ts`), keeping a session another run names or one that began before the run. It never throws.