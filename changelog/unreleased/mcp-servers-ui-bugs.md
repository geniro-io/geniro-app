### Improved

- **MCP servers:** a member's MCP window sums up what works, what needs you and what is off, with the tools each server adds to the agent's context; a row opens what it runs and why it fails, a long list gets a search and a filter, and Geniro's own servers stand in their own group instead of as `geniro_` copies
- **MCP servers:** a chat's MCP window shows Geniro's servers too, and a CLI copy Geniro runs in its place reads as off rather than asking you to sign in
- **MCP servers:** a project's page says these are Geniro's servers, marks the global ones, and opens a project server's details to change, check or delete it
- **MCP servers:** the move window drops the wide indent inside each server, explains what switching off a CLI's copy does and keeps those switches off until the server is ticked, and lists the servers that still need you first, marked in amber
- **MCP servers:** the details panel says the problem and what to press at the top, shows the command whole with a copy button, and the Ready tiles are one height
- **Chats:** the note that some MCP servers are not working this turn is one quiet line in the feed, naming what is wrong with each

### Fixed

- **MCP servers:** a server whose command does not exist on this Mac is no longer offered for the move, and one that cannot start says the command was not found instead of "Connection closed"
- **MCP servers:** a Claude session that started without your claude.ai connectors is restarted on the next turn instead of being kept without them
- **MCP servers:** a member's MCP window counts Geniro's servers that fail or wait for a sign-in among those that need you, shows a server that is off for every agent as off, and names its tool count once
- **Teams:** a member's panel no longer calls servers switched off in the agent's own settings "not connected"
