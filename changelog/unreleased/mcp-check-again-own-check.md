### Fixed

- **MCP servers:** Check again now starts a check of its own and shows its own result, instead of reporting "No answer in 30 s" a few seconds after the press when a check started earlier by a chat was still running; a check that was started earlier and answers after it no longer replaces its result, and an agent's or a sign-in's check no longer counts as your press
- **MCP servers on a paired phone:** Check again waits for the server's own answer instead of showing "daemon unreachable" after 30 seconds
