### Fixed

- Commands and file changes in an agent's script (`sh.run`, `fs.edit`, `fs.write`) now run your Claude hooks as Claude Code itself does: a hook without its own time limit gets 10 minutes to answer instead of one, and the hooks of a plugin your project switched off no longer run.
