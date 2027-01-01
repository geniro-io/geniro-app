---
description: How Geniro starts an MCP server that npx, pnpm, bun, yarn or python runs, outside the chat's folder
paths:
  - "apps/daemon/src/v1/mcp-registry/**/*package-runner*"
  - "apps/daemon/src/v1/mcp-registry/**/*own-folder-launch*"
  - "apps/daemon/src/v1/mcp-registry/**/*shell-commands*"
  - "apps/daemon/src/v1/mcp-registry/**/*npx-from-cache*"
  - "apps/daemon/src/v1/mcp-registry/**/*server-process*"
  - "apps/daemon/src/v1/mcp-registry/**/mcp-server-runtime*"
---
# Servers a package runner starts

- An `npx` (or `npm exec`) server still silent after `NPX_CACHE_AFTER_MS` is also started from npm's cache (`npm_config_prefer_offline`, `utils/npx-from-cache.ts`): the first of the two to answer is kept and the other stopped. `npx <package>@latest` asks the npm registry on every start and, with no network, waits long before it uses the copy it has; npm's `fetch-timeout` does not cover a connect.
- Why a global server is started outside the chat's folder: `mcp-registry.md` → _The gateway_. The server still works in the chat's folder, and a project's own server is started as written, from that project. `utils/package-runners.ts` knows the runners, `utils/own-folder-launch.ts` starts them, writing what it needs into that folder:
  - `npx`, `npm exec`: npm's `script-shell` (`server-shell.sh`) enters the chat's folder, only for the npm started in `npx/`, so an `npx` a package's install step calls stays in the package. `--prefix` is not enough: npm keeps the folder's `node_modules/.bin` on PATH.
  - `pnpm dlx`, `pnpx`, `bunx`, `bun x`: the runner is given the package by name and `server-entry.sh` as the command, which enters the chat's folder and starts the package's program. `yarn dlx` starts only a package's program, so the same entry is a package there (`yarn-entry/`).
  - `python -m`: the module runs through `runpy` with the working folder taken off `sys.path`; no folder changes. `-P` does the same only from Python 3.11, and `PYTHONSAFEPATH` would reach the server's own children.
  - Behind `env`, `nice`, `nohup`, `exec` or a shell's `-c` text (`utils/shell-commands.ts` reads it, never runs it), the runner's words are given to `server-run.sh`, so `$PWD` and the rest of the text still mean the chat's folder. It acts only in that folder, inside it or above it: after `cd` to a folder of the user's own the runner runs as written there.
  - A server bun itself runs (`bunx --bun`, no Node on PATH, a program written for bun, whatever runner started it) would read `bunfig.toml` and `.env` of the chat's folder: `bun_settings` gives it Geniro's empty ones through `BUN_OPTIONS`, and `server-bun.js`, preloaded, takes them away again, so a bun the server starts keeps the project's (one started with `Bun.spawn` and no `env` of its own does not). A server Node runs never gets them. `.env` is kept out from bun 1.3.3.
  - Before bun 1.4.4 `bunx --package` starts a command it finds without installing the package, so `server-run.sh` has it installed first, once a day.
  - Not covered, started as written: a bun older than 1.2.21, which has no `--package` (user decision; a line in the debug log); a runner inside a script file, `$(…)`, `eval`, or a shell text that is itself built from variables; one behind another wrapper program (`arch`, `caffeinate`, `env -S`, a secrets manager's `run`); uncommon spellings (a redirection before the command, an unquoted expansion with spaces, a shell's startup-file option, `yarnpkg`, `pn`, some joined Python flags); a `cd` to a neighbouring folder of the same repository, which reads as the user's own; `uv run` and `poetry run`, which exist to use the folder's project; plain `bun <file>` and a program compiled by bun, which read the folder's settings. Yarn 2 is refused with a message. `uvx` ignores a folder's settings.
