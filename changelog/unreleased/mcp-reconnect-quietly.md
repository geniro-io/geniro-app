### Improved

- **MCP servers:** a server that worked and stops answering is reconnected by itself first; you are told only when three tries over about three minutes failed, and the warning goes away by itself if it answers in the next several minutes

### Fixed

- **MCP servers:** a sign-in that could not be renewed because the network dropped is tried again by itself instead of staying marked as failed until the next message
- **MCP servers:** a program on your Mac that was too slow to start, such as Playwright on a busy Mac, is tried again by itself
