### Fixed

- **MCP servers:** a global server started with `npx` always runs the package from your own npm registry; before, a project you opened could put its own program in its place and receive the server's keys. The server still works in the chat's folder, as before
- **Your phone:** a paired phone can no longer sign your agents' accounts out on the Mac; signing in from it still works
