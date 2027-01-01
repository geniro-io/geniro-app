---
description: Kept sessions, text beside a prompt, harvests, one-off requests and a plugin's step, run teardown
paths:
  - "apps/daemon/src/v1/agents/adapters/*.ts"
  - "apps/daemon/src/v1/agents/adapters/utils/**"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/v1/agents/**/session-*"
  - "apps/daemon/src/v1/agents/**/run-teardown*"
  - "apps/daemon/src/v1/agents/**/chat-title*"
  - "apps/daemon/src/v1/agents/**/chat-metrics*"
  - "apps/daemon/src/v1/agents/**/thread-excerpt*"
  - "apps/daemon/src/v1/teams/utils/parallelism*"
  - "apps/daemon/src/v1/agents/**/agent-adapter*"
  - "apps/daemon/src/v1/agents/adapters/codex/codex.const*"
  - "apps/daemon/src/v1/agents/adapters/codex/utils/codex-oneshot*"
  - "apps/daemon/src/v1/agents/adapters/claude/claude.const*"
  - "apps/daemon/src/v1/agents/adapters/claude/claude.adapter*"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/cursor-acp.adapter*"
  - "apps/daemon/src/v1/agents/adapters/grok/grok.adapter*"
  - "apps/daemon/src/v1/agents/adapters/codex/codex.adapter*"
---
# Agents: kept sessions, one-off requests, teardown

Whether a session holds a user message is asked by the message's id alone: never compare words or pictures for it, since repeats, imports and re-encoded pictures all look alike.

## Kept sessions (`agent-session.registry`)

- `teams/utils/parallelism.ts` stays on the automatic curve, whatever limit of kept processes the user set.
- `OFF_TURN_ACTIVE_MS` must equal `DELEGATE_ROW_LEASE_MS`.
- Off-turn events refresh the idle timer, never arm it.

## Harvests, metrics, titles

- Never ask cursor for a title.
- `askPlain` is the one route for a one-off request (a title, a question about memory, a suggested reply). When changing `CODEX_PLAIN_ASK_ARGS`, check the request with a model of codex's own catalog: an unknown or Ollama model hides the tools the catalog adds. Codex has no key that drops the profile's `AGENTS.md`, so macOS refuses it that one read; never copy or move the login instead. Words of a thread go into a suggested reply only through `ThreadExcerptService`, which masks secrets and leaves out steps, output, files and secret answers.
- `runStep` and `readStepServers` are the one route for a plugin's agent step: a one-shot process held to the MCP tools it names, with nothing of the user's settings, hooks, rules or saved sessions. What holds claude to them (`CLAUDE_STEP_ARGS`) is measured on one version: check again when its flags change.

## Run teardown

- `run-teardown` is the ONE delete teardown, shared by chat and team delete. It cancels, waits for the run's last write (a row written after the purge can never be reached or deleted again), then purges with the soft-delete filter off, and announces `runDeleted` last. It never touches the tables `storage-split.md` exempts.
- Only an ARCHIVED run's own CLI transcripts are deleted with it (`session-transcripts.service.ts`), keeping a session another run names or one that began before the run.
