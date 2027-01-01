### Fixed

- **Shared memory:** a Cursor agent's memory calls draw as memory rows, as its knowledge calls already did, and no longer as plain tool rows
- **MCP servers:** a server file edited by hand with an unquoted value like `*.example.com` is marked as broken and no longer hides every other server

### Internal

- Code written twice is kept once: work queues, the app's calls to its daemon, stored JSON readers, the model settings lists and two dozen small helpers
