---
description: Geniro's own MCP server registry — the server files, their Keychain item, and the move from CLI configs
paths:
  - 'apps/daemon/src/v1/mcp-registry/**'
  - 'apps/daemon/src/v1/agents/utils/keychain-store*'
  - 'apps/daemon/src/utils/approved-file-store*'
  - 'apps/ui/src/renderer/settings/mcp-*'
  - 'apps/ui/src/renderer/components/mcp-server-row*'
  - 'apps/ui/src/renderer/projects/project-mcp-*'
  - 'apps/daemon/src/v1/agents/**/mcp-gateway*'
  - 'apps/daemon/src/v1/mcp/**/*gateway*'
  - 'apps/daemon/src/v1/mcp/code-mode/mcp/**'
  - 'apps/ui/src/renderer/components/mcp-migration-dialog*'
  - 'apps/ui/src/renderer/components/mcp-sign-in-panel*'
  - 'site/oauth/**'
---

# MCP registry

Geniro keeps its own list of MCP servers (`v1/mcp-registry`): global ones and each project's own, served to every CLI's agents through Geniro's gateway (below).

## Files

- One YAML file per server: `<userData>/mcp-servers/global/<name>.mcp.yaml`, `<userData>/mcp-servers/projects/<projectId>/<name>.mcp.yaml` (`McpServerFileSchema`). The name is the file's name: lowercase letters and digits joined by single `-` or `_`, at most 32 characters, unique in its list; a project server may share a global one's name.
- Every file has an approved copy (`.approved/`) and backups (`.backups/`, newest 20), through `ApprovedFileStore` (`apps/daemon/src/utils/approved-file-store.ts`), the same store plugins use. A server is approved only while its text equals the copy. Add and Move approve the file they write (Move approves exactly the command it showed); an Edit in Geniro or a hand edit leaves it `changed` until Review approves it.
- A project's folder, and its servers' Keychain items, are removed when the project is deleted.

## Secrets

- A value marked `{secret: true}` in a file lives in the server's Keychain item: service `geniro.mcp`, account the server id (`global/<name>`, `project/<projectId>/<name>`), value base64 of JSON `{secrets: {env, headers}, tokens?, client?}` — `tokens` the OAuth tokens Geniro's own sign-in got (bound to the URL they were issued for), `client` how Geniro is known to the server's authorization server. Written through `KeychainStore` (`security -i` on stdin, verified by reading back), every value registered for redaction on read and write. Deleting a server deletes its item.
- Never a secret value in a file, SQLite, settings.json, a log line or a response. The list answers only which secret names are missing.

## Finding servers in the CLIs

- Discovery reads each CLI's own definitions through its adapter (`readMcpServerSources`): claude's profile `.claude.json` (top-level and each folder under `projects`) and `<folder>/.mcp.json`; codex's user and project layers of `config/read`; cursor's `~/.cursor/mcp.json` and `<root>/.cursor/mcp.json`. A CLI with no reader (grok) is listed as unreadable, and so is each config file that exists but does not parse (cli, file, reason) — the other files' servers still show. A remote server with no key is `oauth` only when the CLI's own needs-sign-in record names it (claude's `mcp-needs-auth-cache.json`); otherwise its sign-in is `unknown`, moved as `auth: unknown`, until a connection tells. Discovery never connects to a server. Folders are every Geniro project's folder plus the folders claude's file keeps servers for; profiles are each CLI's default plus its configured profiles.
- Read only: a CLI's config and its tokens are never written, copied or moved. Copy key reads the secret values from the source CLI config at the press and writes them to the Keychain.
- One URL or one command line is one server, whatever CLIs and scopes define it. A server defined only for a folder moves into the Geniro project with that folder, or to the global list on the user's choice; hosts that admit only catalog clients (`MCP_BLOCKED_HOSTS`) do not move.
- A server whose CLI source a registry file names in `movedFrom` is no longer offered.
- A move writes only the sources chosen into `movedFrom`, so only their CLI copies are ever switched off: by default every profile of a server with no sign-in, and only each CLI's first profile not yet moved (the default one first) of a server signed in or keyed — another profile may hold another account (`McpDiscoveredSource.ticked`); once Geniro holds such a server (`inGeniro`, or a source already moved), no profile is ticked. A server found again with the same URL or command line as one already in its list (`inGeniro`) moves by adding its sources to that file; one name with another definition in the same list moves under `<name>-<profile>` (`renamedFrom`).

## Sign-in

- Geniro signs in to a remote server itself (`McpOAuthService`), only on the user's Sign in press (Mac only): the server's protected-resource metadata, then its authorization server's, PKCE S256, and the client in this order — dynamic registration where the server has a registration endpoint, else Geniro's metadata document (`site/oauth/client-metadata.json`, its URL the client id) where the server takes one AND a GET of the document answers with it (until Pages publishes it, it does not), else a client id the user registered by hand, asked for in the app before any browser trip. Sign-in never rests on the hosted document while the server offers registration: a server that takes the document fetches it, and a 404 there is an error page in the user's browser. A stored client is reused only for the authorization server that issued it and the same return address (a hand-entered one binds to the first server it signs in to; a registered one is registered again after the daemon's port changes); the metadata-document client is never reused but chosen again each time; otherwise the client is chosen again, so a client and its secret never reach another server. The return address is the daemon's own, `http://127.0.0.1:<port>/v1/mcp/oauth/callback`, the one public exact path in `token.guard`; its `state` is 256 bits, spent on first sight, and lasts 10 minutes.
- Tokens are bound to the server URL they were issued for: a changed URL needs a new sign-in and sends nothing; the old tokens are revoked where the server offers it and dropped on an Edit of the address, or at the next sign-in after a hand edit. An access token about to end, or one the server answered 401 to, is renewed before use; a renewal the server refuses makes the server `needs_sign_in`, any other failed one `failed` — either keeps its CLI copies on. Sign out revokes where the server offers it and forgets the tokens and the client.
- A server moved as `auth: unknown` is settled by its first connection: a 401 rewrites the file `auth: oauth` (its approval kept, Geniro made the change), an answer reads as no sign-in.
- Credential-bearing requests (code exchange, renewal, registration, revocation) never follow a redirect.

## The popup

- `components/mcp-migration-dialog.tsx` lists the servers not moved yet, grouped Global, each project, and Folders without a project, with a tick per profile, and moves the picked ones in one press; it writes no CLI config, signs in to nothing and copies no key — each moved row offers its next step. It opens once on the desktop after onboarding, What's new and the guide settle when there is something to move (`mcpMigrationOffered`), after a CLI profile is added in Settings (filtered to that profile, `only`), and from Settings → MCP servers.

## The gateway

- Each turn asks `McpGatewayDirectory.forTurn` (`v1/agents`, filled by `McpGatewayService`) which registry servers it gets: the global list, then the run's project's own (a project server wins over a global one of its name), minus the project's switches (`projects.mcpRegistryDisabled`, global names) and the member's (`mcpRegistryDisabled`, server ids). A read-only turn gets none.
- Each server reaches the CLI as one more MCP server, `geniro_<name>`, at `/v1/mcp/<runId>/<memberId>/servers/geniro_<name>`, opened by the member's call token (`AgentTurnInput.mcpGateway`). Never under the server's bare name: a CLI switches its own copy off by name. In code mode its tools are listed nowhere (`?tools=hidden`) and reached as `mcp.<name>.<tool>()` in `execute`; prompts and resources pass through either way.
- A server that stops answering keeps its last listed tools on the CLI's list; a call to one ends as a tool error saying why (`<name> is not answering: <reason>`).
- A member is served only what its last turn was offered. Geniro's client of a server (`McpClientPool`) is opened on first use and closed after the kept-session idle window; a command server runs one process per server and folder, owned by `McpServerProcesses`.
- A CLI waits on every MCP server's tools/list before its first model call, so the gateway never holds it long on a slow server: a shown list waits at most `MCP_LIST_WAIT_MS` (1.5 s) when Geniro knows the server's last list, and up to `MCP_FIRST_LIST_WAIT_MS` (10 s) once per server file and launch when it knows none; a hidden one (code mode) and one for a server whose last connection failed wait not at all. Each then gets the list the server gave last (empty if none) while the listing finishes behind the answer. The last tools, prompts and resources lists survive a relaunch in `<userData>/mcp-server-lists.json` (`.claude/rules/storage-split.md`). A connect has one 30 s deadline, both transports included, and falls back to SSE only when the Streamable HTTP request is refused with 400, 404 or 405.
- Status: `ready` once reached, `failed` when the last connection failed, `not_checked` before either; an outcome counts only for the file text and Keychain values it was reached with. `needs_sign_in` while an OAuth server has no usable sign-in (Sign in below). A failed connection's reason is said in plain words (`utils/connection-problem.ts`); the tool, prompt and resource counts show only while the last connection succeeded.
- A moved server's CLI copies are switched off on Geniro's turns (`mcpDisabled`, chats included) only for the CLI, profile and folder its `movedFrom` names, and only while its Geniro copy is `ready` — reached since the daemon started, with its current file and keys: not approved, keys missing, not signed in, not reached yet or a failed last connection keep the CLI copy on (D13, D19). A call the agent or the user cancels says nothing about the server. A Move and a Copy key start a check, and a turn waits for one under way, so the CLI copy goes off from the first turn once Geniro reached its copy. grok has no per-turn switch.
- A gateway tool call is held to the chat's approval rule; its card offers a one-time Approve and Deny, "Allow this tool in this chat" and "Allow <name> in this chat" (`McpGatewayGrants`, memory only), and none of the CLI's own remembering answers. Reading a prompt or a resource raises no card.
