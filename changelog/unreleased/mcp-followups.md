### Improved

- **MCP servers:** a server that offers skills or long-running tasks now says, on its panel, in the move window and in an agent's server check, that Claude gets its skills and background tasks only from its own copy of the server
- **MCP servers:** signing in to a server that accepts Geniro's published client description now uses it first, so the server no longer collects a new registration from Geniro each time; a server that does not accept it still gets one

### Fixed

- **MCP servers:** deleting a server, or turning it off everywhere, while one of its long tasks runs now asks the server to stop that task
- **MCP servers:** a sign-in the server turned down, or one that came back without a code, now says why on the server's row instead of only "Not signed in", on the phone too
- **MCP servers:** a call a server runs as a long task now sends the same request headers and gets the same check of its answer as any other call
