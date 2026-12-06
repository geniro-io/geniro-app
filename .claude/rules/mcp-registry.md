---
description: Geniro's own MCP server registry — the server files, their Keychain item, and the move from CLI configs
paths:
  - "apps/daemon/src/v1/mcp-registry/**"
  - "apps/daemon/src/v1/agents/utils/keychain-store*"
  - "apps/daemon/src/utils/approved-file-store*"
  - "apps/ui/src/renderer/settings/mcp-*"
  - "apps/ui/src/renderer/components/mcp-server-row*"
  - "apps/ui/src/renderer/projects/project-mcp-*"
---

# MCP registry

Geniro keeps its own list of MCP servers (`v1/mcp-registry`): global ones and each project's own. Agents do not use it yet — the gateway comes in a later part — so Settings → MCP servers and the project block stay hidden behind `MCP_REGISTRY_VISIBLE` until then.

## Files

- One YAML file per server: `<userData>/mcp-servers/global/<name>.mcp.yaml`, `<userData>/mcp-servers/projects/<projectId>/<name>.mcp.yaml` (`McpServerFileSchema`). The name is the file's name: lowercase letters and digits joined by single `-` or `_`, at most 32 characters, unique in its list; a project server may share a global one's name.
- Every file has an approved copy (`.approved/`) and backups (`.backups/`, newest 20), through `ApprovedFileStore` (`apps/daemon/src/utils/approved-file-store.ts`), the same store plugins use. A server is approved only while its text equals the copy. Add and Move approve the file they write (Move approves exactly the command it showed); an Edit in Geniro or a hand edit leaves it `changed` until Review approves it.
- A project's folder, and its servers' Keychain items, are removed when the project is deleted.

## Secrets

- A value marked `{secret: true}` in a file lives in the server's Keychain item: service `geniro.mcp`, account the server id (`global/<name>`, `project/<projectId>/<name>`), value base64 of JSON `{secrets: {env, headers}}` (later parts add tokens and the client registration). Written through `KeychainStore` (`security -i` on stdin, verified by reading back), every value registered for redaction on read and write. Deleting a server deletes its item.
- Never a secret value in a file, SQLite, settings.json, a log line or a response. The list answers only which secret names are missing.

## Finding servers in the CLIs

- Discovery reads each CLI's own definitions through its adapter (`readMcpServerSources`): claude's profile `.claude.json` (top-level and each folder under `projects`) and `<folder>/.mcp.json`; codex's user and project layers of `config/read`; cursor's `~/.cursor/mcp.json` and `<root>/.cursor/mcp.json`. A CLI with no reader (grok) is listed as unreadable, and so is each config file that exists but does not parse (cli, file, reason) — the other files' servers still show. A remote server with no key is `oauth` only when the CLI's own needs-sign-in record names it (claude's `mcp-needs-auth-cache.json`); otherwise its sign-in is `unknown`, moved as `auth: unknown`, until a connection tells. Discovery never connects to a server. Folders are every Geniro project's folder plus the folders claude's file keeps servers for; profiles are each CLI's default plus its configured profiles.
- Read only: a CLI's config and its tokens are never written, copied or moved. Copy key reads the secret values from the source CLI config at the press and writes them to the Keychain.
- One URL or one command line is one server, whatever CLIs and scopes define it. A server defined only for a folder moves into the Geniro project with that folder, or to the global list on the user's choice; hosts that admit only catalog clients (`MCP_BLOCKED_HOSTS`) do not move.
- A server whose CLI source a registry file names in `movedFrom` is no longer offered.
