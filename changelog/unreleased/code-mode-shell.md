### Internal

- **Code mode:** scripts can run shell commands behind a switch that is off by default (`sh.run`), held to the chat's approval mode, the CLI's own permission rules and Claude's Bash hooks; a script's file reads and MCP calls now follow the CLI's permission rules too, and "Allow in this chat" can cover commands that start the same way.
