### Improved

- **MCP servers:** an agent that calls a tool a server no longer has is told the closest tools it does have, and one whose arguments the server refuses is shown the tool's signature
- **MCP servers:** an agent's script sends at most six calls to one server at once, and tries a read-only call again when the server says to slow down
