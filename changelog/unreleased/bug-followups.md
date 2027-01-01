### Fixed

- A working chat opened while the list filter hides it no longer reads as free, so a message typed there waits in the queue and leaves once the turn ends
- A team thread whose members work in the background keeps its place in the chat list instead of jumping when the list is read again
- An artifact attached to a thread's question is linked in its card's header too, not only under the thread's messages
- The working agents chip above the message box always shows, however many other chips fold away
- A working agent's tile in the Agents chip shows its spinning ring again
- A script card's code and its logs open from two buttons in its header instead of two rows under it
- **MCP servers:** Add server names a second unnamed CLI profile by its folder instead of calling it Default

### Internal

- The sleep watch test no longer fails now and then when the whole suite runs
