---
description: Geniro's own MCP server registry — the server files, their Keychain item, and the move from CLI configs
paths:
  - "apps/daemon/src/v1/mcp-registry/**"
  - "apps/daemon/src/v1/agents/utils/keychain-store*"
  - "apps/daemon/src/utils/approved-file-store*"
  - "apps/ui/src/renderer/settings/mcp-*"
  - "apps/ui/src/renderer/components/mcp-server-row*"
  - "apps/ui/src/renderer/projects/project-mcp-*"
  - "apps/daemon/src/v1/agents/**/mcp-gateway*"
  - "apps/daemon/src/v1/mcp/**/*gateway*"
  - "apps/daemon/src/v1/mcp/code-mode/mcp/**"
  - "apps/ui/src/renderer/components/mcp-migration-*"
  - "apps/ui/src/renderer/components/mcp-sign-in-panel*"
  - "site/oauth/**"
  - "apps/daemon/src/v1/mcp/tools/*-mcp-server*/**"
  - "apps/daemon/src/v1/mcp/tools/mcp-server-args*"
---
# MCP registry

Geniro keeps its own list of MCP servers (`v1/mcp-registry`): global ones and each project's own, served to every CLI's agents through Geniro's gateway.

## Files

- One YAML file per server (`McpServerFileSchema`), named by it, with an approved copy and backups through `ApprovedFileStore`, the store plugins use. A server is approved only while its text equals the copy: Add and Move approve exactly what they showed; an Edit or a hand edit leaves it `changed` until Review.
- One server in several projects is a project's own copy (user decision 2026-12-08), which shadows a global one of its name there; its stored keys are copied only when asked, its OAuth tokens never (a refresh token rotates). Move takes the whole Keychain item.

## Secrets

- A value marked `{secret: true}` lives in the server's Keychain item (service `geniro.mcp`, account the server id), written through `KeychainStore`, registered for redaction on read and write, deleted with the server. Never a secret value in a file, SQLite, settings.json, a log line or a response.
- `security -i` cuts a line at 4095 bytes, so a long value is kept as parts under two generations, the account's own item written last: a write cut short leaves the value it found. A Keychain error never quotes `security`'s output, which echoes the value.
- A failed read is never "no key": the server reports `failed`, its CLI copies stay on and `signedIn` stays true. An unanswered read pauses further ones, so each server does not add a timeout to a turn.
- What counts as a secret is one rule, `v1/mcp-registry/utils/secret-like.ts` and its byte-identical twin `apps/ui/src/shared/secret-like.ts`: by name or by value; a `${VAR}` reference never. A header that holds only a setting is written into the file (user decision 2026-12-10).

## Finding servers in the CLIs

- Discovery reads each CLI's own definitions through its adapter (`readMcpServerSources`) and never connects. A CLI's config and tokens are never written, copied or moved; Copy key reads the values at the press and writes them to the Keychain.
- One URL or one command line is one server. A move writes only the chosen sources into `movedFrom`, so only their CLI copies are ever switched off, and only while the CLI still defines that server at the address it was named at (`match`). Of a server signed in or keyed only the first profile is ticked: another may hold another account.

## Sign-in (`McpOAuthService`)

- Only on the user's press, on the Mac: PKCE S256, and Geniro's metadata document (`site/oauth/client-metadata.json`) where the server takes one AND a GET of it answers, else dynamic registration, else a client id entered by hand before any browser trip. A client and its secret never reach another authorization server.
- The return is `/v1/mcp/oauth/callback`, the one public exact path; its `state` is 256 bits, spent on first sight and short-lived, and its `iss` is checked before anything else, showing none of the return's own error text. Credential-bearing requests never follow a redirect.
- Tokens are bound to the URL they were issued for: a changed URL needs a new sign-in and sends nothing. One renewal per server at a time re-reads the Keychain first and stores its token only if the ones it renewed are still stored; else it revokes it. Sign out, a dropped address or removal ends a sign-in in flight (`epochs`). One server's Keychain changes run one at a time.
- The scope is the server's own, plus `offline_access` where it is listed, without which some providers issue no refresh token.
- A keyed or unauthenticated server that answers 401 while its metadata names an authorization server offers Sign in instead of asking for a key (user decision 2026-12-10). A failed sign-in names its kind in `problem`; the panel never reads the error text to decide.

## The gateway

- Each turn asks `McpGatewayDirectory.forTurn` which servers it gets: global, then the project's own, minus the project's and the member's switches. A read-only turn gets none. A member is served only what its last turn was offered.
- A server reaches the CLI as `geniro_<name>`, opened by the member's call token, never under its bare name: a CLI switches its own copy off by name.
- A tool call is held to the chat's approval rule; its card offers a one-time answer and this-chat grants, none of the CLI's own remembering answers. Reading a prompt or a resource raises no card.
- A server that stops answering keeps its last listed tools; a call to one ends as a tool error saying why. A tool's own error, `mcp.describe` of a tool the server does not have, and a 403 to one request leave the server `ready`; a 401 anywhere, or a 403 to a connect or list, does not. Code mode reads the first two only after the pool's work returned (outside `McpClientPool.use`), so no turn note names the server.
- A CLI waits on every server's list before its first model call, so a slow server is held only briefly and gets its last list (`mcp-server-lists.json`) while the listing finishes behind. A client opened only to read lists is closed quickly. A command server runs one process per server and folder, owned by `McpServerProcesses`.
- An `npx` (or `npm exec`) server still silent after `NPX_CACHE_AFTER_MS` (6 s) is also started from npm's cache (`npm_config_prefer_offline`, `utils/npx-from-cache.ts`): the first of the two to answer is kept and the other stopped. `npx <package>@latest` asks the npm registry on every start and, with no network, waits over a minute before it uses the copy it has; npm's `fetch-timeout` does not cover a connect.
- Tasks: a call to a server that declares them is polled to its end (`utils/mcp-task-call.ts`), given up with `tasks/cancel`; `input_required` fails the call. That path repeats what `callTool` does (param headers, the output schema).
- **Two sides, switched apart.** The Geniro side is the global, project and member switch; the CLI side is each copy in `movedFrom`. Switching one never flips the other. One exception: while the Geniro server is given to the turn but does not work through no choice of the user's, or is not reached yet, its CLI copies stay on. How long a turn waits for a first contact depends on what is known of the server (user decision 2026-12-16); a check not done goes on behind the turn.
- **Retries between turns.** Geniro tries a remote server whose last connection got no answer again by itself (`utils/silent-server-retries.ts`; user decision 2026-12-22, the one exception to connecting only for a turn or a press): after 15 s, 30 s, 1, 2 and 5 minutes, then not until a turn or a press. It lasts only while the last outcome is no answer, which each try reads again right before it connects: any other outcome (an answer, a refusal, `Address not found`), from any caller, ends it at once, as do switching the server off, editing or removing it and stopping the daemon. A command server is never retried this way, and a turn still does not wait for the silent one.
- A turn running without a CLI copy is told so for that server, so the agent does not read the CLI's refusal as a ban. A thread is told once when a server it should have had is left out, a team run once for all its members.
- grok has no per-turn switch, so a grok member given any Geniro server is warned it may load it twice.
- Status counts only for the file text and Keychain values it was reached with. What the gateway does not pass on is said where the server is shown (`gatewayDrops`).
- A remote server's network failure that another host shared within a minute, none having answered in it (`McpClientPool.networkLooksDown`), adds a hint to check the network, placed before the address so a long address never cuts it off: in the server's row (which gives a failure two lines), never in a turn's note.

## The pages and the popup

- The migration popup (`components/mcp-migration-dialog.tsx`) is one flat list of cards, each acting at once with one move; it writes no CLI config, signs in to nothing and copies no key. Grouping is `moveGroupOf` (`mcp-migration-groups.ts`), which the banner's count shares. Dismiss touches only settings.json.
- `signInPress` is the one place that words the sign-in press. A `check()` joined while one runs is followed by the joiner's own when the first leaves the server unreached.

## From the chat

- `read_mcp_servers` and `check_mcp_server` are offered to every member and auto-approved; their answers carry no value: addresses, command lines and problems are masked, missing keys are names only. Check takes only an approved server.
- `save_mcp_server`, `delete_mcp_server`, `switch_mcp_server` and `move_mcp_servers` are resource cards for a chat and a team lead; the press re-checks what the card pinned. Save and Move are `macOnly` (user decision 2026-12-10).
- An agent never passes a key: a value `secret-like.ts` reads as one is refused `KEY_IN_ARGUMENTS`; it names keys and the user types them. A move's card offers one tick, off by default, that copies the keys from the CLI config (user decision 2026-12-10).
- A call means the global list, the run's own project, or a project named by id — never another project unnamed.
