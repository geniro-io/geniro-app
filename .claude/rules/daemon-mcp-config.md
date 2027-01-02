---
description: Agent caches and MCP configuration — vocabulary cache invalidation and writes to each CLI's own MCP config
paths:
  - "apps/daemon/src/v1/agents/**/model-vocabulary*"
  - "apps/daemon/src/v1/agents/**/cache-reset*"
  - "apps/daemon/src/v1/agents/**/agent-mcp*"
  - "apps/daemon/src/v1/agents/**/mcp-mismatch*"
  - "apps/daemon/src/v1/agents/adapters/**/*mcp*"
  - "apps/daemon/src/v1/agents/adapters/**/*.adapter.ts"
  - "apps/daemon/src/v1/agents/services/context-window.store*"
  - "apps/daemon/src/v1/agents/services/agent-session.registry*"
---
# Agent caches and MCP configuration

## Caches

- An adapter's `listModels` asks the CLI itself, never a cache of its own: `ModelVocabularyStore` would file an old answer as new. Grok still reads its stored handshake there, a known oddity and no pattern to copy.
- Clear Agent Cache forgets cached answers only, never the harvest stores or `ContextWindowStore` (measurements nobody can re-take), and re-probes no CLI.

## MCP config writes

One of the two exceptions to "geniro writes only its own files" (the other: `daemon-agents-adapters.md` → _Run teardown_). Always through the CLI's own key, lock or mechanism, and never with a backup copy, since these files hold keys:

- **claude toggle**: `projects[<claudeProjectKey>].disabledMcpServers` in `~/.claude.json`, under `proper-lockfile` at `~/.claude.json.lock`; atomic, mode-preserving, fsynced (`rewriteHomeConfig`).
- **cursor toggle**: the CLI's own `mcp enable|disable` in the folder.
- **Plugin copy** (cursor, `~/.cursor/mcp.json`): strict re-read, refuse unparseable or conflicting names, atomic fsynced write. No credential; nothing host-bound may read `${env:…}`.
- **Server definitions**: user scope of the listing's profile only. Nothing in the body of a definition is logged.
- claude's `mcp-needs-auth-cache.json` is the one CLI cache geniro edits: it deletes a server's key once the server is seen connected; leave an unreadable record alone.
- A server moved into Geniro's registry is switched off per turn only (`AgentTurnInput.mcpDisabled`), never by a write to the CLI's config.

## Kept sessions

- An MCP change marks the kept sessions it reaches stale. Only an `mcp` mark waits while the process `holdsWork`, with an `info` row and a prompt note saying so (user decision).
