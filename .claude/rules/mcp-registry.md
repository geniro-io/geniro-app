---
description: Geniro's own MCP server registry — the server files, their Keychain item, sign-in, the gateway, what a CLI's account brings, the tools
paths:
  - "apps/daemon/src/v1/mcp-registry/**"
  - "apps/daemon/src/v1/agents/utils/keychain-store*"
  - "apps/daemon/src/utils/approved-file-store*"
  - "apps/daemon/src/utils/yaml-merge*"
  - "apps/daemon/src/v1/agents/**/mcp-gateway*"
  - "apps/daemon/src/v1/agents/**/account-connections*"
  - "apps/daemon/src/v1/mcp/**/*gateway*"
  - "apps/daemon/src/v1/mcp/code-mode/mcp/**"
  - "site/oauth/**"
  - "apps/daemon/src/v1/mcp/tools/*-mcp-server*/**"
  - "apps/daemon/src/v1/mcp/tools/mcp-server-args*"
  - "apps/daemon/src/v1/agents/utils/child-env*"
---
# MCP registry

## Files

- No write Geniro makes approves a server's file by itself, except Add, a Move from a CLI and Connect of an issue tracker, which approve exactly what they showed. A write made in place (the switch, a CLI copy's switch, the settled sign-in) keeps the state it finds: an approved file stays approved, a `changed` one `changed`. Add to project and a move between the global list and a project approve the file in its new place only when the source was approved.
- One server in several projects is a project's own copy (user decision). Its OAuth tokens are never copied with it: a refresh token rotates.
- On a server of the user's a Mac's servers are lists of their own, changed on that Mac alone (`machine-sync.md`).

## Secrets

- Never a secret value in a file, SQLite, settings.json, a log line or a response. What a server writes back may quote a secret, so it is masked where it comes in, before any log, cut or store.
- A variable reference in a server's file is filled from the environment a child of the daemon gets (`buildChildEnv`), so a CLI's isolated credential never reaches a server. A reference in `args` is left as written: the program or its shell may fill it itself.
- A header that holds only a setting is written into the file (user decision).

## Finding servers in the CLIs

- Finding the servers of the CLIs (`readMcpServerSources`) never connects to one. A CLI's config and tokens are never written, copied or moved. Only Copy key reads key values there, at the press, and writes them to the Keychain.

## Sign-in (`McpOAuthService`)

- A sign-in starts only on the user's press, on the Mac, with PKCE S256. A client and its secret never reach another authorization server.
- The `state` of a return is random and too long to guess. Credential-bearing requests never follow a redirect to another origin, and an OAuth request follows none.
- A renewal the provider refuses makes the server `needs_sign_in`; any other failure (no network) is `failed` and keeps the tokens. One server's Keychain changes run one at a time.
- A keyed or unauthenticated server that answers 401 while its metadata names an authorization server offers Sign in instead of asking for a key (user decision). The sign-in panel goes by the kind in `problem`, never by the error text.

## The gateway

- A server reaches the CLI as `geniro_<name>`, never under its bare name: a CLI switches its own copy off by name.
- A CLI waits on every server's list before its first model call, so a slow server is held only briefly and gets its last list.
- A GLOBAL server that a package runner starts is found from `<userData>/mcp-servers/npx/`, never from the chat's folder, whose packages, settings and programs would otherwise run with the server's keys (user decision). How each runner is held to that: `mcp-package-runners.md`.
- Switching the Geniro side (the global, project or member switch) never flips a CLI copy's own switch, nor the other way round. A project's or a member's switch never closes the server's clients, since other chats use the same client and process. How long a turn waits for a first contact depends on what is known of the server (user decision).
- **A plugin's agent step** (`plugins-checks.md`) reaches the global servers and those of its project under a token and a run id of its own that end with it. It is offered only the servers it names, no code-mode bridge, and each tool only while its mark is what the user approved. A look reads the lists and calls nothing.
- Geniro tries a server whose last failure may pass by itself (`mayPass`; for a command server silence only) again on its own a few times. Only that and a plugin's agent step connect without a turn or a press.
- The user asked for this automatic reconnect instead of an immediate report (user decision). A server that has answered under its file before is reported only once the third try failed (`QUIET_TRIES`); the user's own check reports at once.
- A turn running without a CLI copy is told so for that server, so the agent does not read the CLI's refusal as a ban.

- `McpTrackerReadsService` is the one way the daemon itself calls an issue tracker. Its limits: `network-constraints.md`, item 10.

## What a CLI's account brings

- Claude's connectors and ChatGPT's apps are kept out of every agent from the windows that list them, an agent's and a chat's; no exceptions for one agent (user decision). Switching them writes no CLI config. That switch is stronger than any other switch or list, so a new path that starts a turn asks `McpGatewayDirectory` what is off. A run another Geniro of the user's started here is held to what is off there as well (`machine-sync.md`). Never say that the connections of an app Geniro can neither read nor switch are off.
- **Off means Geniro never starts it, for anything**: a turn, a cache warm-up, a listing, a health check and a plugin's look alike.
- A reading older than the last switch that turned one on is never served as the answer.

## From the chat

- What `read_mcp_servers` and `check_mcp_server` answer carries no secret value: addresses, command lines and problems are masked, missing keys are names only. Check takes only an approved server.
- The Save and Move cards of MCP servers are `macOnly` and approve exactly the text the card showed (user decision).
- The routes: Add, Edit, typing a key (only for a secret name the file already has), a hand-entered client id and Sign in are behind `DesktopOnlyGuard`; the others answer a paired device too.
- The card of a move offers one tick, off by default, that copies the keys from the CLI config (user decision).
- A call means the global list, the run's own project, or a project named by id — never another project unnamed, and the card names the project it writes to (user decision).
