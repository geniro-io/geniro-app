### Fixed

- In a worktree or a subfolder, commands, file reads and file changes in an agent's script now also obey the deny and ask rules and the hooks in your main checkout's `.claude/settings.local.json`, as Claude Code itself does; before, a guard written only there did not stop them. Its allow rules still give a script no extra permission.
- A local `disableAllHooks` setting now wins over the user and project ones for an agent's script, as in Claude Code, and never switches off your administrator's hooks.
