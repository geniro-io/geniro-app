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
- `sessionResumable` answers from what each CLI saved, since none keeps a prompt it was killed within seconds of. A reading with no answer keeps `resumable`.
- `reload_skills` is sent only by the command-list probe, never on a live chat.
- The CLI's note to the model on a stopped call is replaced with `CLAUDE_STOPPED_CALL_RESULT`; a refusal carrying the user's words stays as written.
- A CLI that refuses to start a turn for a cause that passes, before the prompt reached the model, stamps `startRefused` on its `error` event. `AgentSessionRegistry.startTurn` then starts the same turn again after each of `REFUSED_START_RETRY_DELAYS_MS`, telling each pause as a notice. The last refusal is the turn's error with Retry, and never a start without Code Mode, which the CLI makes permanent (user decision); the pool's side is `daemon-team-calls.md` → _Agent pool_. claude's is a Code Mode session resumed while the organization's policy cannot be read (`code_mode_refusal` ending in `admin_unread`).
- Every AskUserQuestion answer goes on `response` and per question on `answers` (`withResponse`); no caller picks the field. Every claude driver path wires both halves of `ClaudeQuestionLeadIn` / `withNotice`.
- **A plugin's answering hook** (`utils/claude-permission-hooks.utils.ts`): a plugin's `PermissionRequest` hook races Geniro's card, and the first answer wins. One whose `timeout` is over `CLAUDE_ANSWERING_HOOK_SECONDS` waits for a person, so a turn with the permission dialogue loads a copy of that plugin without it (`--plugin-dir`). Measurements: `CLAUDE_PLUGIN_DIR_FLAG`.
  - Never switch the whole plugin off: its `PreToolUse` hooks, MCP servers and skills go with it. Never touch a hook in the user's own settings, a shorter hook, or the user's files.
  - Never pass a copy of a plugin that is off in this folder: the copy turns it on. A project file's `false` counts from the folder, its repository root and a worktree's main checkout.
  - The copy lives in the system temp folder, for the process's life: under userData the path has a space, and an unquoted `${CLAUDE_PLUGIN_ROOT}` hook silently never runs.
  - The notice is written from what the CLI says it loaded, on the thread once per run (`oncePerRun`, `OnceNotices`). A plugin a copy would lose something of (saved options, a data folder, two installed versions) keeps its hook, and the notice says so.
- Lapsed-account markers are evidence-gated (`[]` until observed).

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
- `chat-title` writes a title only while it is still exactly what this service derived (a manual rename is permanent) and checks ownership before any spawn. Never ask cursor for a title. A title a CLI is asked for is a one-shot turn on a cheap model, with the user's MCP servers withheld and in a temp folder (no project instructions billed), at most `CHAT_TITLE_UPGRADE_TURNS` times a run, failed asks included.
- Nothing in `utils/` is named after a CLI. `CliSession.ask` stays additive: control replies and events never consume each other's lines.

## Run teardown

- `run-teardown` is the ONE delete teardown, shared by chat and team delete. It cancels, waits for the run's last write (a row written after the purge can never be reached or deleted again), then purges with the soft-delete filter off, and announces `runDeleted` last. It never touches the tables `storage-split.md` exempts.
- Only an ARCHIVED run's own CLI transcripts are deleted with it (`session-transcripts.service.ts`), keeping a session another run names or one that began before the run. It never throws.