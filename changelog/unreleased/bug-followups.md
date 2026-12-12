### Fixed

- A working chat opened while the list filter hides it no longer reads as free, so a message typed there waits in the queue and leaves once the turn ends
- A team thread whose members work in the background keeps its place in the chat list instead of jumping when the list is read again
- **MCP servers:** Add server names a second unnamed CLI profile by its folder instead of calling it Default

### Internal

- The sleep watch test no longer fails now and then when the whole suite runs
