### Improved

- Code mode: an agent's script can pause for a few seconds between two looks at something, instead of failing because it has no timers
- Code mode: an agent's script can read and write files in the temporary folder Claude Code gave its own session; another session's folder stays closed, and writes still follow the chat's approval mode
- Code mode: a line a script's answer repeats, such as the note above every page it read, shows once with its count, so a long read fills less of the agent's context
