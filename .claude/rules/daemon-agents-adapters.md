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
- A CLI that refuses to start a turn for a cause that passes, before the prompt reached the model, stamps `startRefused` on its `error` event. `AgentSessionRegistry.startTurn` then starts the same turn again after each of `REFUSED_START_RETRY_DELAYS_MS`, telling each pause as a notice. The last refusal is the turn's error with Retry: never handed to another pool member, never started without Code Mode, which the CLI makes permanent (user decision). claude's is a Code Mode session resumed while the organization's policy cannot be read (`code_mode_refusal` ending in `admin_unread`).
- Every AskUserQuestion answer goes on `response` and per question on `answers` (`withResponse`); no caller picks the field. Every claude driver path wires both halves of `ClaudeQuestionLeadIn` / `withNotice`.
- Lapsed-account markers are evidence-gated (`[]` until observed).

## Kept sessions (`agent-session.registry`)

- One kept CLI process per run key, separate from `ProcessRegistry` (turns). It must subscribe to `session.closed`: a dead session is not idle.
- Idle window and ceiling are the user's (`Settings.keptSessionIdleMinutes`, `keptSessionLimit`), pushed through the desktop-only `PUT /v1/agents/sessions/config`, in memory only; defaults `SESSION_IDLE_MS` and `sessionCeilingFor`. One window for every run. A changed window re-times waiting entries on awake time. `teams/utils/parallelism.ts` stays on the automatic curve.
- Eviction never takes a turn in flight, a parked card, an entry with off-turn activity within `OFF_TURN_ACTIVE_MS`, or a chat's or member's own conversation used within `RECENTLY_USED_MS`; with nothing else to close it goes over the ceiling. Callee conversations go before own ones, least recently used first. `OFF_TURN_ACTIVE_MS` must equal `DELEGATE_ROW_LEASE_MS`.
- Off-turn events refresh the idle timer, never arm it.
- The idle close and a finished card's close (`closeFinishedRun`) are graceful: stdin, then SIGTERM to the group, then SIGKILL. Eviction, staleness, teardown and shutdown are immediate. A closing process stays in `processRoots` until it exits. `closeFinishedRun` closes nothing while any turn of the run is in flight.
- A close that interrupted work writes one row (`noteInterruptedSession`). One that stopped detached commands also owes the next prompt-carrying turn a `warning` row and a `<geniro-note>` naming them (`utils/session-replacement-notes.ts`).

## Harvests, metrics, titles

- The MCP harvest is age-bounded; the skill harvest is keyed `(agent, cwd, configDir)`: the profile is the account. The MCP listing's cache key includes `configDir` and its read is single-flight, since it launches the user's servers.
- `chat-metrics` composes only; each adapter answers from its own `UsageReadChannel`.
- `chat-title` writes a title only while it is still exactly what this service derived (a manual rename is permanent) and checks ownership before any spawn. Never ask cursor for a title.
- Nothing in `utils/` is named after a CLI. `CliSession.ask` stays additive: control replies and events never consume each other's lines.

## Run teardown

- `run-teardown` is the ONE delete teardown, shared by chat and team delete. It never touches the tables `storage-split.md` exempts.
- Only an ARCHIVED run's own CLI transcripts are deleted with it (`session-transcripts.service.ts`), keeping a session another run names or one that began before the run. It never throws.
