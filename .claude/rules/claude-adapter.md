---
description: The claude CLI adapter — first-prompt MCP gate, refused starts, questions, mid-turn answers, plugins that answer for the user
paths:
  - "apps/daemon/src/v1/agents/adapters/claude/**"
---
# The claude adapter

- **First-prompt MCP gate** (`TurnDriver.awaitPromptReady`): a process's first prompt waits on `mcp_status` until two identical readings show nothing `pending`, under the silence, stall and ceiling limits of the `CLAUDE_MCP_READY_*` constants. Read `mcpServers`, not `servers`; only `pending` blocks. A cancel during the hold drops the prompt; a throwing gate sends it anyway.
  - The "still starting" notice leaves out only servers the registry confirms are copies of a connected Geniro server of the turn. Names are compared as they are, never by slug.
- A process that resumes nothing is spawned with `--session-id <uuid>`, announced as `session_assigned` before the first prompt.
- `sessionHoldsMessage` goes by claude's `uuid` of the message (`daemon-agents-adapters.md`).
- `reload_skills` is sent only by the command-list probe, never on a live chat.
- The CLI's note to the model on a stopped call is replaced with `CLAUDE_STOPPED_CALL_RESULT`; a refusal carrying the user's words stays as written.
- A CLI that refuses to start a turn for a cause that passes, before the prompt reached the model, stamps `startRefused` on its `error` event. `AgentSessionRegistry.startTurn` then starts the same turn again after each of `REFUSED_START_RETRY_DELAYS_MS`, telling each pause as a notice. The last refusal is the turn's error with Retry, and never a start without Code Mode, which the CLI makes permanent (user decision); the pool's side is `daemon-team-calls.md` → _Agent pool_. claude's is a Code Mode session resumed while the organization's policy cannot be read (`code_mode_refusal` ending in `admin_unread`).
- Every AskUserQuestion answer goes on `response` and per question on `answers` (`withResponse`); no caller picks the field. Every claude driver path wires both halves of `ClaudeQuestionLeadIn` / `withNotice`.
- **The answer to a mid-turn message** (`ClaudeMidTurnAnswer`): words before a tool call can come back as a "progress update", a summary in a `thinking` block. After the CLI took a message of the user's, the first one becomes a `text` event; every other stays `reasoning`. It is told by the API's facts alone: it follows the reasoning block of the same message, or its message counts `thinking_tokens: 0`; never by its language or wording. Every claude driver path wires it.
- **Plugins that answer for the user** (`CLAUDE_ANSWERING_PLUGINS`): their `PermissionRequest` hook races Geniro's card and the first answer wins, so every claude turn runs with them off (`enabledPlugins` in `--settings`), never through the user's files. A one-off request (`askPlain`) has every hook off.
  - The list names plugins; never recognise one by what its hooks look like: a long time-out does not tell an app's window from a hook meant to deny. Add one only after reading that it brings nothing else a user relies on.
  - `answeringPluginsOn` reads the settings in the CLI's measured order, for the notice only to be true. "Plugin off" is told once on this Mac (`oncePerInstall`, `<userData>/shown-notices`), only for a plugin the profile holds and never by a hidden lessons turn; before the server listens, `RunNoticeWriter.rememberShown` saves what rows already told (`AdapterConfig.installNoticeIds`) so no clean-up deletes it first, and a failure there only logs; when the CLI still loaded it, a warning instead, once per run (`oncePerRun`).
- Lapsed-account markers are evidence-gated (`[]` until observed).
