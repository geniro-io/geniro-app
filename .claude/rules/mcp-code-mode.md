---
description: Code mode — the execute sandbox, what a script may do, permission rules, shell, files and MCP calls in a script
paths:
  - "apps/daemon/src/v1/mcp/code-mode/**"
  - "apps/daemon/src/v1/mcp/tools/execute/**"
  - "apps/daemon/src/v1/agents/**/script-*"
  - "apps/daemon/src/v1/agents/**/chat-grants*"
  - "apps/daemon/src/v1/agents/**/*code-mode*"
  - "apps/daemon/src/v1/agents/adapters/claude/**/*hook*"
  - "apps/daemon/src/v1/agents/adapters/claude/**/*rules*"
  - "apps/ui/src/renderer/chats/script-*"
---
# Code mode

- The index's ceiling, `indexHint` and how a tool words an answer a script reads: `mcp-tools.md` → _Code mode_.
- The sandbox is QuickJS in a worker thread, one fresh worker per script: never give the realm fs, network, process, module loading or a timer but `sleep`.
- Inner rows carry `parentCallId`, never `parentToolUseId` (a sub-agent's child).
- The reading of what a script's calls came to (`started`, `effects`) is a twin of the renderer's `callStateOf`: change both.

## What a script may do

- A `geniro.*` call is held to the run's own approval rule through `CodeModeSink.decide`. Never add a second policy for it.
- Every other call is a `ScriptCapability` behind its own switch in `codeModeBridges`, decided by ONE pure policy, `decideScriptAction`.
- With ask rules and no deny rule at all, a command in `auto` goes on a card only where its text names an ask rule: one hidden in a script file or built from pieces passes, as it does through the CLI's own shell (user decision).
- A command grant ("Allow in this chat") never reaches the CLI's own Bash.
- The `settings.local.json` of the repository's MAIN checkout, which claude reads from a worktree and from a subfolder, only ever ADDS a guard to a script's calls: its allow rules and a `disableAllHooks: true` never count (stricter than claude, user decision).
- `sh` runs a line under `/bin/zsh -c` wherever the Mac has zsh (the kill guard reaches zsh, never `/bin/sh`) and ends its process group with it. A program that detached itself from a script's command is not stopped (user decision). A hook that rewrites the call refuses it, and a hook's allow takes away no card. Never let a settings or plugin file as it is now take away a hook the CLI process started with, `disableAllHooks` included: claude runs a plugin's old hooks to the end of the process and a settings file's for some seconds, so an agent could write its guard away.
- `fs.edit` and `fs.write` read a deny or ask rule and the protected paths on the real path AND on the path as the script wrote it, `acceptEdits` and the folder grant on the real path only. A Read deny refuses a change of that file too.
- The CLI's scratchpad joins neither `acceptEdits` nor the folder grant, and `sh.run`'s `cwd` does not reach it. `fs.list`, `fs.glob` and `fs.grep` run no hook at all, not even one for `Glob` or `Grep`, so a file only a hook guards still shows in a search. Never pass the caller's glob to ripgrep: it overrides `.gitignore`.
