### Fixed

- In a worktree or a subfolder, commands, file reads and file changes in an agent's script now also obey the deny and ask rules and the hooks in your main checkout's `.claude/settings.local.json`, as Claude Code itself does; before, a guard written only there did not stop them. That file can only add a guard: its allow rules give a script no extra permission, and it switches none of your other hooks off.
- A folder's own local `disableAllHooks` setting now wins over the user and project ones for an agent's script, as in Claude Code, and never switches off your administrator's hooks.
- Reading a file from an agent's script now obeys your Claude hooks for its Read tool, so a hook that guards a secret file guards it from scripts too, and is refused while your Claude settings file cannot be read. Listing and searching files still run no hooks: only a deny rule keeps a file out of them.
