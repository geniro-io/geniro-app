---
description: ACP and cursor transport — the throwaway config dir, named configurations, ACP sessions, instruction delivery
paths:
  - "apps/daemon/src/v1/agents/adapters/acp/**"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/**"
  - "apps/daemon/src/v1/agents/adapters/utils/**"
  - "apps/daemon/src/v1/agents/utils/own-work-folders*"
---
# ACP and cursor transport

`adapters/acp/` is shared by cursor ("Cursor (legacy)" in the UI) and grok (`daemon-grok.md`).

## Sessions

- One process per conversation; never go back to one per turn, and never tell agents not to background work.
- `AcpSession` holds only what outlives a turn (transport, protocol ids, latest config reply, delivered instructions); everything else lives on a fresh `AcpTurnDriver` a turn.
- Never map window sizes in geniro.
- `cursor-agent acp` ignores EOF: closing its stdin does not end it.

## Follow-ups

- Cursor forgets a prompt stopped before the agent's first step, and one cut off after its first words: what the saved conversation lacks goes out again, never when the stop was not confirmed.
- Never drop an accepted follow-up silently: every path that empties `queuedFollowUps` without sending emits `follow_up_dropped`.

## The cursor profile

- `CURSOR_CONFIG_DIR` never moves the account. A named configuration's run gets `AGENT_CLI_CREDENTIAL_STORE=memory` beside its token, never the token alone: outside the memory store the CLI writes it over the Keychain login. The token is registered as a secret.

## Folder trust

- `--trust` is passed only for a folder geniro made for agents to work in (`isOwnWorkFolder`, `utils/own-work-folders.ts`, the one list; a new such folder joins it) and for a probe's throwaway folder. Trusting any other folder is the user's decision, given by the **Trust this folder** press. Never `--yolo` or `-f`: they also stop the CLI asking before commands.
- For that press a client sends the row's seq or the call's id, never a path. Geniro stores no trust.

## Results, permissions and failures

- Never reintroduce the `-p` cursor adapter, its `.cursor/mcp.json` merge or its trust probe.
- `tool_compose` carries a tool name and a byte count, never arguments.

## Reading cursor's own files

- Cursor's `store.db` is opened read-only, never written. The context is never estimated from the transcript.
- Running commands come from `<data dir>/projects/<slug>/terminals/<id>.txt` (`cursor-terminals.utils.ts`): the process table shows neither heredocs nor compound lines, and `AwaitShell` sends no ACP frame at all.
