---
description: Host tools — monitor, stop_monitor and list_monitors: the managed stream, batching, delivery between turns, monitor rows and the boot sweep
paths:
  - "apps/daemon/src/v1/agents/**/monitor*"
  - "apps/daemon/src/v1/agents/**/managed-stream*"
  - "apps/daemon/src/v1/agents/**/command-shell*"
  - "apps/daemon/src/v1/teams/services/monitor-graph-delivery*"
  - "apps/daemon/src/v1/mcp/tools/monitor/**"
  - "apps/daemon/src/v1/mcp/tools/stop-monitor/**"
  - "apps/daemon/src/v1/mcp/tools/list-monitors/**"
  - "apps/ui/src/renderer/chats/monitor-payload*"
---
# Host tools — monitors

- A plugin's command keeps `/bin/sh`, as its description promises, never the `COMMAND_SHELL` of `monitor` and `sh.run`.
- `commandShellLine` has zsh read the unquoted words of a monitor and of `sh.run` as sh does (user decision). `$var` holding a pattern is not expanded: a value would then also run zsh's `(e:…:)` qualifiers.
- The monitor tools are never auto-approved: no `isHost<Name>Call`. The CLI's remember choices remember the TOOL, so the permission card says remembering approves every later monitor command (user decision).

## Delivery

- A monitor's text sits in a `monitor-output-<random>` fence, and its message names the monitors still running, or output that looks final reads as the monitor being over.

## Rows and restarts

- `monitors[]` on a `system` payload is a twin of the renderer's `chats/monitor-payload.ts`.
- A restart never starts a monitor again.

## The user's Stop (user decision)

- Stopping a monitor of a member's OWN conversation starts no turn. A callee's monitor still wakes it, since its call stays open on it.
- **Tell the agent now** opens a turn at the press with every stop owed to that conversation.
