---
description: Agent instructions — the one seam that composes every turn's instruction block, its parts and their order
paths:
  - "apps/daemon/src/v1/agents/**/agent-instructions*"
  - "apps/daemon/src/v1/agents/**/user-instruction-files*"
  - "apps/daemon/src/v1/agents/**/host-project-instructions*"
  - "apps/daemon/src/v1/teams/**/*-instructions*"
  - "apps/daemon/src/v1/teams/**/stage-text*"
  - "apps/daemon/src/v1/teams/**/callee-text*"
  - "apps/daemon/src/v1/teams/**/*instruction-sizes*"
  - "apps/daemon/src/v1/projects/utils/project-instruction*"
  - "apps/daemon/src/v1/mcp/services/mcp-server.service*"
  - "apps/daemon/src/v1/mcp/tools/**/*.instructions.ts"
  - "apps/daemon/src/v1/agents/adapters/agent-adapter*"
  - "apps/daemon/src/v1/teams/**/team-chat*"
---
# Agent instructions

## Composition

- Every turn's instruction block is composed at one seam: `AgentAdapter.composeSystemPrompt` → `turnInstructionParts` (`utils/agent-instructions.ts`). Adapters never join the parts themselves.
- Order is precedence, general → specific: `TURN_INSTRUCTION_SOURCES` is the list. A member's own instructions outrank the user's custom ones; keep them peer fields, never one joined string.
- `internalProbe` turns get no preamble, no background-work note and no reply-language line.
- Per-turn text that varies per run belongs in `SESSION_CONTEXT_SOURCES` (memory index, knowledge index, `taskInstructions`), never in the system prompt: claude caches its appended prompt as one block, so per-run text voids its reuse across sessions. On claude the session context rides a `<host-context>` document block, never the user's text block, whose text its `UserPromptSubmit` hooks receive as the user's words. It goes with a new session's first ordinary turn, and again only when its text changes or after a main-thread compaction.
- geniro's MCP server has one name in every run and CLI (`HOST_MCP_SERVER_NAME`), for the same cache; isolation is the endpoint URL and call token, never the name. Readers still accept the old `geniro-<run8>` (`isHostMcpServerName`).

## Delivery

- claude: `--append-system-prompt`. codex: the thread's `developerInstructions`. ACP: inside the prompt, AFTER the user's words, in `<host-context>`, since the CLI names the chat from the prompt text; once per session, again only when it changed.

## The preamble

- It contradicts the CLI's own claim that output goes to a terminal. Every claim in it must match this renderer; never promise remote images or image output blocks, and say nothing about response length.
- It names each host tool by the situation it is for and leaves the how to the tool's description: claude lists MCP tools by name only. Name a tool by its `HOST_*_TOOL` name, conditionally, and name no CLI.
- A new tool is named there (`mcp-tools.md` → _Adding or changing a tool_). Each of claude's own tools geniro withholds (`CLAUDE_WITHHELD_TOOLS`) is named beside the tool that replaces it.
- Questions go through a question tool (`daemon-question-cards.md`); with none offered the agent takes a default. The preamble and `ask_user_question`'s description say the same.
- "Marking your answer" follows the turn's lane (`utils/answer-lane.ts`): an ordinary reply marks through `record_outcome`, a call returns its report unmarked, a lessons chat ends with its short reply, a turn without the endpoint is told nothing. Never tell a run to call a tool it was not given. After changing these texts, measure on real turns.
- The background-work note is per CLI and must stay true of its adapter's hold. Never inject a reminder mid-turn instead: it arrives as a user message.
- Never tell an agent to end its turn only to wait for an `execute` hand-back (user decision; one wording, `handBackText`).
- Code mode has its own variant (`GENIRO_UI_PREAMBLE_CODE_MODE`); every readout of the preamble shows the current mode's.

## Snapshots

- `Run.replyLanguage`, `Run.customInstructions`, `Run.projectInstructions` and `Run.memoryIndex` are snapshotted when the run is made, never read live: they join `sessionKey`, so a live read would respawn the kept CLI mid-conversation. An edit reaches the next chat; nothing rewrites what a run already holds.
- claude also gets the reply language in the turn's own `--settings`. A later `--settings` replaces an earlier one, so the last carries every key (`claudeSettingsArgs`).
- Custom instructions have no length limit.
- The memory index opens with `MEMORY_INDEX_PREFACE` (data, not instructions), carries titles only, only the entries `daemon-memory.md` lets in, is masked again on every turn, and is composed only where the MCP tools were delivered.
- A builder chat's brief (`Run.teamInstructions`) is the one part re-composed from live state (`ChatService.rebriefTeamChat`), written only when its text changed. A team whose file is gone keeps the stored brief.
- Which project's instructions a run gets: `ProjectScopeService.placeNewRun`, the same resolution as shared memory (`daemon-projects-tasks.md`).