### Improved

- **MCP servers:** the window that moves servers from your CLIs is now one list of cards, each with its own **Move**, **Turn off CLI copy** and **Dismiss** that act at once, its result shown on the card
- **MCP servers:** each card marks the CLI copies the chosen project's agents load and says where Geniro already has the server
- **MCP servers:** **Dismiss** stops offering a server you keep in a CLI, without touching its config; dismissed servers fold at the end of the list with **Restore**
- **MCP servers:** **Add server** opens as a window instead of a side panel

### Fixed

- **MCP servers:** a project's page now offers the servers found in the CLI profiles its agents use, not only those in its folder, so they can be moved into that project
- **MCP servers:** two different servers that share a name in two CLI profiles show as two cards, and moving one no longer switches off the other's CLI copy
