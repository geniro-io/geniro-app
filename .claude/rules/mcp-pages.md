---
description: The MCP servers page, its rows and filters, and the migration popup
paths:
  - "apps/ui/src/renderer/mcp/**"
  - "apps/ui/src/renderer/settings/mcp-*"
  - "apps/ui/src/renderer/settings/use-*mcp*"
  - "apps/ui/src/renderer/components/mcp-*"
  - "apps/ui/src/renderer/components/connection*"
  - "apps/ui/src/renderer/components/every-agent-switch*"
  - "apps/ui/src/renderer/teams/use-account-switch*"
  - "apps/ui/src/renderer/projects/project-mcp-*"
  - "apps/daemon/src/v1/mcp-registry/utils/connection-problem*"
---
# MCP servers page

- Viewing the MCP servers page connects to no server and starts none.
- Linear and Jira are connected on Settings → Integrations alone (user decision); this page lists a connected one as any other server.
- The page lists Geniro's own servers alone (user decision). A window of an agent or a chat that lists what a CLI's account brings names the account and carries the switch that keeps it out of every agent: no other place has one.
- A server stands under an account's name only where something read of that account names it, and the switch for all is named after the connectors it turns off, never after every server of the account.
- A project's switches are written through `useProjectMcpSwitches` alone.
- A move in the migration window writes no CLI config, signs in to nothing and copies no key.
- What a server or a CLI reported is never shown as a state; its text is only copied (`Copy details`) and holds no secret. The reasons `failureOf` words are the twin of the daemon's `connectionProblem`.
- A switched row never leaves its group or place while the list is on show (user decision), until the list is drawn for another place, filter, search or account, or is opened anew.
