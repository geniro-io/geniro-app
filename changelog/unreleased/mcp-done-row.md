### Improved

- **MCP servers:** in the move window a finished server now carries a green **Done** that is easy to spot

### Fixed

- **MCP servers:** a server just moved no longer reads as done while its connection is still being checked, or while its key is missing or refused
- **MCP servers:** changing a server while its connection is being checked, such as turning off its CLI copy, no longer leaves it unchecked with the CLI copy still on
- **MCP servers:** the move window catches up after Geniro's background engine restarts, instead of showing a check that is no longer running

### Internal

- Two tests no longer fail, or leave processes running, on a Mac with a long process list
