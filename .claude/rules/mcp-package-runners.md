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

- An npx server still silent after a while is also started from npm's cache: `npx <package>@latest` asks the npm registry on every start and, with no network, waits long before it uses the copy it has. npm's `fetch-timeout` does not help, since it does not cover a connect.
- Why a global server is started outside the chat's folder: `mcp-registry.md` → _The gateway_.
  - For npx, `--prefix` is not enough to keep the chat's folder out: npm keeps the folder's `node_modules/.bin` on PATH.
  - For `python -m`, `-P` keeps the working folder out only from Python 3.11, and `PYTHONSAFEPATH` would reach the server's own children.
  - For a server bun runs, the folder's `.env` is kept out only from bun 1.3.3.
  - Not covered, started as written: a bun older than 1.2.21, which has no `--package` (user decision); a runner inside a script file, `$(…)`, `eval`, or a shell text that is itself built from variables; one behind another wrapper program (`arch`, `caffeinate`, `env -S`, a secrets manager's `run`); uncommon spellings (a redirection before the command, an unquoted expansion with spaces, a shell's startup-file option, `yarnpkg`, `pn`, some joined Python flags); a `cd` to a neighbouring folder of the same repository, which reads as the user's own; `uv run` and `poetry run`, which exist to use the folder's project; plain `bun <file>` and a program compiled by bun, which read the folder's settings.
