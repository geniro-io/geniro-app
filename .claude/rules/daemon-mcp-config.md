---
description: Agent caches and MCP configuration — vocabulary cache invalidation and writes to each CLI's own MCP config
paths:
  - 'apps/daemon/src/v1/agents/**/model-vocabulary*'
  - 'apps/daemon/src/v1/agents/**/cache-reset*'
  - 'apps/daemon/src/v1/agents/**/agent-mcp*'
  - 'apps/daemon/src/v1/agents/**/mcp-mismatch*'
  - 'apps/daemon/src/v1/agents/adapters/**/*mcp*'
  - 'apps/daemon/src/v1/agents/adapters/**/*.adapter.ts'
---

# Agent caches and MCP configuration

## Caches

- `ModelVocabularyStore` serves an answer older than 30 minutes and re-asks the CLI behind it. An adapter's `listModels` therefore asks the CLI itself, never its own cache: an old answer would be filed as new.
- A codex or cursor that gives no model list is not started again at once: its adapter waits 30 s, doubling to 30 min, per profile and CLI version (`utils/probe-backoff.ts`). Clear Agent Cache and a sign-in or out ask at once.
- `ModelVocabularyStore` never files an answer that could not be obtained (an empty list). `forgetAgent` on sign-in or out carries an epoch, so in-flight answers are discarded.
- Clear Agent Cache forgets cached answers only, never the harvest stores or `ContextWindowStore` (measurements nobody can re-take), and re-probes no CLI.

## MCP config writes

One of the two exceptions to "geniro writes only its own files" (the other: `daemon-agents-adapters.md` → _Run teardown_). Always through the CLI's own key, lock or mechanism, and never with a backup copy, since these files hold keys:

- **claude toggle**: `projects[<claudeProjectKey>].disabledMcpServers` in `~/.claude.json`, under `proper-lockfile` at `~/.claude.json.lock`; atomic, mode-preserving, fsynced (`rewriteHomeConfig`). Refuse an unparseable file.
- **cursor toggle**: the CLI's own `mcp enable|disable` in the folder.
- **codex toggle**: `config/value/write`, only for servers its user `config.toml` defines, plus `codex_apps` through `features.apps` (refused when a project, profile or managed layer sets it).
- **Plugin copy** (cursor, `~/.cursor/mcp.json`): strict re-read, refuse unparseable or conflicting names, atomic fsynced write. No credential; nothing host-bound may read `${env:…}`.
- **Server definitions**: user scope of the listing's profile only. claude touches only top-level `mcpServers`; codex goes through `config/batchWrite` or `codex mcp add`, never TOML by hand. Saves carry the read version and are refused if it moved; `codex mcp add` is refused when the name exists. Add values are registered with `registerSecret` before the CLI runs; nothing in a body is logged.
- claude's `mcp-needs-auth-cache.json` is the one CLI cache geniro edits: delete a server's key once it is seen connected; leave an unreadable record alone.
- codex config is read from the USER layer, never the effective config, whose defaults and plugin servers would then be written into the user's file.
- The toggle's profile is part of the address: the write lands in the file the read came from.
- A server moved into Geniro's registry is switched off per turn only (`AgentTurnInput.mcpDisabled`), never by a write (`mcp-registry.md` → _The gateway_).

## Kept sessions

- An MCP change MARKS the sessions it reaches stale (`markStaleWhere`); never close them mid-turn. Only an `mcp` mark waits while the process `holdsWork`, with an `info` row and a prompt note saying so (user decision). An account change, a compaction or a pool hand-off never waits and outranks it.
- A server sign-in is `succeeded` only once the server is seen connected (`verifying` until then).
