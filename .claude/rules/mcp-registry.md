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

- One YAML file per server (`McpServerFileSchema`), named by it, with an approved copy and backups through `ApprovedFileStore`, the store plugins use (but a deleted server takes its backups with it, as its card says). A server is approved only while its text equals the copy: Add and a Move from a CLI approve exactly what they showed; an Edit or a hand edit leaves it `changed` until Review. No other write Geniro makes approves a file by itself. One made in place (the switch, a CLI copy's switch, the settled sign-in) keeps the state it finds: an approved file stays approved, a `changed` one `changed`. Add to project and a move between the global list and a project write the file in a new place without its old approved copy: approved there only when the source was, else `unapproved`.
- One server in several projects is a project's own copy (user decision 2026-12-08), which shadows a global one of its name there; its stored keys are copied only when asked, its OAuth tokens never (a refresh token rotates). Move takes the whole Keychain item.

## Secrets

- A value marked `{secret: true}` lives in the server's Keychain item (service `geniro.mcp`, account the server id), written through `KeychainStore`, registered for redaction on read and write, deleted with the server. Never a secret value in a file, SQLite, settings.json, a log line or a response.
- `security -i` cuts a line at 4095 bytes, so a long value is kept as parts under two generations, the account's own item written last: a write cut short leaves the value it found. A write then removes the parts it replaced, and a delete removes the parts of BOTH generations, so no piece of a token stays behind. A Keychain error never quotes `security`'s output, which echoes the value.
- A failed read is never "no key": the server reports `failed`, its CLI copies stay on and `signedIn` stays true. An unanswered read pauses further ones, so each server does not add a timeout to a turn; a write is never paused.
- A `${VAR}`, `${VAR:-default}` or `${env:VAR}` in a file's plain env or header value is filled when the server is launched (`utils/env-references.ts`), from the environment a child of the daemon gets (`buildChildEnv`), so a CLI's isolated credential never reaches a server. One that is not set makes the server `failed`, naming it, and its CLI copies stay on. A reference in `args` is left as written: the program or its shell may fill it itself.
- An Edit writes the Keychain inside the file's own write (`before`), once the version and the text are known to be good, and puts it back when the file then cannot be written: a refused Edit leaves both as they were, so the same save works again.
- What counts as a secret is one rule, `v1/mcp-registry/utils/secret-like.ts` and its byte-identical twin `apps/ui/src/shared/secret-like.ts`: by name or by value; a `${VAR}` reference never. A header that holds only a setting is written into the file (user decision 2026-12-10).

## Finding servers in the CLIs

- Discovery reads each CLI's own definitions through its adapter (`readMcpServerSources`) and never connects. A config file that does not parse, and a CLI with no reader, are listed as unreadable with the reason, and the other files' servers still show. A CLI's config and tokens are never written, copied or moved; Copy key reads the values at the press and writes them to the Keychain.
- One URL or one command line is one server. Hosts that admit only catalog clients (`MCP_BLOCKED_HOSTS`) do not move. A move writes only the chosen sources into `movedFrom`, so only their CLI copies are ever switched off, and only while the CLI still defines that server at the address it was named at (`match`); a Claude plugin or account connector the user tied by hand has no address and goes off by name alone.
- Ticked by default (`tickSources`): every profile of a server with no sign-in; of one signed in or keyed, only each CLI's first profile not yet moved, the default one first, because another may hold another account, and none once Geniro holds that server.

## Sign-in (`McpOAuthService`)

- Only on the user's press, on the Mac: PKCE S256, and Geniro's metadata document (`site/oauth/client-metadata.json`) where the server takes one AND a GET of it answers, else dynamic registration, else a client id entered by hand before any browser trip. A stored client is reused only for the authorization server that issued it and the same return address, a registered one only for the same scope too, so it is registered again once the daemon's port changes. A hand-entered one binds to the first server it signs in to, and the metadata document is chosen again each time. So a client and its secret never reach another authorization server.
- The return is `/v1/mcp/oauth/callback`, the one public exact path; its `state` is 256 bits, spent on first sight and short-lived, and its `iss` is checked before anything else (another one, or none where the metadata says it is always sent, stops the sign-in), showing none of the return's own error text. Credential-bearing requests never follow a redirect.
- Tokens are bound to the URL they were issued for: a changed URL needs a new sign-in and sends nothing, and the old tokens are revoked where the server offers it and dropped, on an Edit of the address or at the next sign-in after a hand edit. One renewal per server at a time re-reads the Keychain first and stores its token only if the ones it renewed are still stored; else it revokes it. A renewal the provider refuses makes the server `needs_sign_in`; any other failure (no network) is `failed` and keeps the tokens. Sign out revokes the tokens where the server offers it and forgets them and the client, but for one entered by hand, kept whole, its secret included. Sign out, a client id set by hand, a dropped address or removal ends a sign-in in flight (`epochs`): a code exchange still out stores nothing and revokes what it got, and a browser return to an earlier sign-in is refused. The client a sign-in chose is stored with its tokens, only when it completes: one started and abandoned leaves the working sign-in as it was. One server's Keychain changes run one at a time.
- The scope is the server's own, plus `offline_access` where it is listed, without which some providers issue no refresh token.
- A keyed or unauthenticated server that answers 401 while its metadata names an authorization server offers Sign in instead of asking for a key (user decision 2026-12-10). A failed sign-in names its kind in `problem`; the panel never reads the error text to decide.

## The gateway

- Each turn asks `McpGatewayDirectory.forTurn` which servers it gets: global, then the project's own, minus the project's and the member's switches. A read-only turn gets none. A member is served only what its last turn was offered.
- A server reaches the CLI as `geniro_<name>`, opened by the member's call token, never under its bare name: a CLI switches its own copy off by name.
- A tool call is held to the chat's approval rule; its card offers a one-time answer and this-chat grants, none of the CLI's own remembering answers. Reading a prompt or a resource raises no card.
- A server that stops answering keeps its last listed tools; a call to one ends as a tool error saying why. A 401 or 403 is the server's answer: the call reads `failed`, never `unknown`, which is for one that went out and got no answer, so the agent does not send it twice. A 403 to one tool call, prompt or resource read is that request's alone: the server stays `ready` and keeps its connection, so its other calls go on. A tool's own error and `mcp.describe` of a tool the server does not have leave it `ready` too, and so does a call the agent or the user cancels; a 401 anywhere, or a 403 to a connect or list, does not. Code mode reads a tool's error and that `mcp.describe` only after the pool's work returned (outside `McpClientPool.use`), so no turn note names the server.
- A CLI waits on every server's list before its first model call, so a slow server is held only briefly and gets its last list (`mcp-server-lists.json`) while the listing finishes behind. A client opened only to read lists is closed quickly. A command server runs one process per server and folder, owned by `McpServerProcesses`.
- An `npx` (or `npm exec`) server still silent after `NPX_CACHE_AFTER_MS` (6 s) is also started from npm's cache (`npm_config_prefer_offline`, `utils/npx-from-cache.ts`): the first of the two to answer is kept and the other stopped. `npx <package>@latest` asks the npm registry on every start and, with no network, waits over a minute before it uses the copy it has; npm's `fetch-timeout` does not cover a connect.
- A GLOBAL server that a package runner starts is found from `<userData>/mcp-servers/npx/`, never from the chat's folder, whose packages, settings and programs would otherwise run with the server's keys (user decision 2026-12-25). The server still works in the chat's folder, and a project's own server is started as written, from that project. `utils/package-runners.ts` knows the runners, `utils/own-folder-launch.ts` starts them, writing what it needs into that folder:
  - `npx`, `npm exec`: npm's `script-shell` (`server-shell.sh`) enters the chat's folder, only for the npm started in `npx/`, so an `npx` a package's install step calls stays in the package. `--prefix` is not enough: npm keeps the folder's `node_modules/.bin` on PATH.
  - `pnpm dlx`, `pnpx`, `bunx`, `bun x`: the runner is given the package by name and `server-entry.sh` as the command, which enters the chat's folder and starts the package's program. `yarn dlx` starts only a package's program, so the same entry is a package there (`yarn-entry/`).
  - `python -m`: the module runs through `runpy` with the working folder taken off `sys.path`; no folder changes. `-P` does the same only from Python 3.11, and `PYTHONSAFEPATH` would reach the server's own children.
  - Behind `env`, `nice`, `nohup`, `exec` or a shell's `-c` text (`utils/shell-commands.ts` reads it, never runs it), the runner's words are given to `server-run.sh`, so `$PWD` and the rest of the text still mean the chat's folder. It acts only in that folder, inside it or above it: after `cd` to a folder of the user's own the runner runs as written there.
  - Not covered: a bun older than 1.2.21, which has no `--package` (it runs as before, with a line in the debug log); a runner inside a script file, `$(…)`, `eval`, or a shell text that is itself built from variables; `uv run` and `poetry run`, which exist to use the folder's project. Yarn 2 is refused with a message. `uvx` ignores a folder's settings.
- Tasks: a call to a server that declares them is polled to its end (`utils/mcp-task-call.ts`), given up with `tasks/cancel`; `input_required` fails the call. That path repeats what `callTool` does (param headers, the output schema).
- **Two sides, switched apart.** The Geniro side is the global, project and member switch; the CLI side is each copy in `movedFrom`. Switching one never flips the other. Only the server's own switch (or its removal) closes its clients, cancelling the tasks they follow; a project's or a member's changes only the next turn's offer, since other chats use the same client and process. One exception: while the Geniro server is given to the turn but does not work through no choice of the user's, or is not reached yet, its CLI copies stay on. How long a turn waits for a first contact depends on what is known of the server (user decision 2026-12-16); a check not done goes on behind the turn.
- **Retries between turns.** Geniro tries a remote server whose last connection got no answer again by itself (`utils/silent-server-retries.ts`; user decision 2026-12-22, the one exception to connecting only for a turn or a press): after 15 s, 30 s, 1, 2 and 5 minutes, then not until a turn or a press. It lasts only while the last outcome is no answer, which each try reads again right before it connects: any other outcome (an answer, a refusal, `Address not found`), from any caller, ends it at once, as do switching the server off, editing or removing it and stopping the daemon. A command server is never retried this way, and a turn still does not wait for the silent one.
- A turn running without a CLI copy is told so for that server, so the agent does not read the CLI's refusal as a ban. A thread is told once when a server it should have had is left out, a team run once for all its members.
- grok has no per-turn switch, so a grok member given any Geniro server is warned it may load it twice.
- Status counts only for the file text and Keychain values it was reached with. What the gateway does not pass on is said where the server is shown (`gatewayDrops`).
- A remote server's network failure that another host shared within a minute, none having answered in it (`McpClientPool.networkLooksDown`), adds a hint to check the network, placed before the address so a long address never cuts it off: in the server's row (which gives a failure two lines), never in a turn's note.

## The pages and the popup

- The migration popup (`components/mcp-migration-dialog.tsx`) is one flat list of cards, each acting at once with one move; it writes no CLI config, signs in to nothing and copies no key. A server defined only in a project's folder goes to that project, whatever place is picked (`targetScopeOf`). Grouping is `moveGroupOf` (`mcp-migration-groups.ts`), which the banner's count shares. Dismiss touches only settings.json.
- `signInPress` is the one place that words the sign-in press. A `check()` joined while one runs is followed by the joiner's own when the first fails or leaves the server offered but unreached (`isUnreached`). A user's press joins only another press's check, never a turn's.

## From the chat

- `read_mcp_servers` and `check_mcp_server` are offered to every member and auto-approved; their answers carry no value: addresses, command lines and problems are masked, missing keys are names only. Check takes only an approved server.
- `save_mcp_server`, `delete_mcp_server`, `switch_mcp_server` and `move_mcp_servers` are resource cards for a chat and a team lead in its own conversation, never while it answers a call; the press re-checks what the card pinned. Save and Move are `macOnly` and approve exactly the text the card showed (user decision 2026-12-10); a saved text that differs from it stays `changed` for Review.
- The routes: Add, Edit, typing a key (only for a secret name the file already has), a hand-entered client id and Sign in are behind `DesktopOnlyGuard`; the others answer a paired device too.
- An agent never passes a key: a value `secret-like.ts` reads as one is refused `KEY_IN_ARGUMENTS`; it names keys and the user types them. A move's card offers one tick, off by default, that copies the keys from the CLI config (user decision 2026-12-10).
- A call means the global list, the run's own project, or a project named by id — never another project unnamed, and the card names the project it writes to (user decision 2026-12-10).