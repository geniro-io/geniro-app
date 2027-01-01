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
  - "apps/daemon/src/v1/agents/utils/late-script-result*"
  - "apps/daemon/src/v1/agents/adapters/claude/utils/claude-settings*"
  - "apps/daemon/src/v1/memory/memory.types.ts"
---
# Agent instructions

## Composition

- Per-turn text that varies per run belongs in `SESSION_CONTEXT_SOURCES` (memory index, knowledge index, `taskInstructions`), never in the system prompt: claude caches its appended prompt as one block, so per-run text voids its reuse across sessions. On claude the session context rides a `<host-context>` document block, never the user's text block, whose text claude's `UserPromptSubmit` hooks receive as the user's words.
- geniro's MCP server has one name in every run and CLI (`HOST_MCP_SERVER_NAME`), for the same cache; isolation is the endpoint URL and call token, never the name.

## The preamble

- Every claim in the preamble must match this renderer; never promise remote images or image output blocks, and say nothing about response length.
- The preamble names each host tool by the situation it is for and leaves the how to the tool's description: claude lists MCP tools by name only.
- The preamble and `ask_user_question`'s description say the same about questions: change both.
- Never tell a run to call a tool it was not given. After changing the text on marking an answer, measure on real turns.
- The background-work note is per CLI and must stay true of its adapter's hold. Never inject a reminder mid-turn instead: it arrives as a user message.
- Never tell an agent to end its turn only to wait for an `execute` hand-back (user decision; one wording, `handBackText`).

## Snapshots

- `Run.replyLanguage`, `Run.customInstructions`, `Run.projectInstructions` and `Run.memoryIndex` are snapshotted when the run is made, never read live: they join `sessionKey`, so a live read would respawn the kept CLI mid-conversation.
- A later `--settings` of claude replaces an earlier one, so one flag carries every key (`claudeSettingsArgs`).
- Custom instructions have no length limit.
- The memory index opens with `MEMORY_INDEX_PREFACE` (data, not instructions), carries titles only and only the entries `daemon-memory.md` lets in.
