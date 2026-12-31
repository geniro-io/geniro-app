### Improved

- Agents are called Claude, Codex or Cursor from the first moment the app opens, not by their command-line name while it loads
- A project's "Runs as" line, a saved run configuration and a resource card name the model as the model menu does (Opus 5.5), not by its raw id
- A button that is working on your press shows a spinner and keeps its size across dialogs and settings pages
- The reasons Geniro gives for an agent or MCP server it cannot change write the product name as Geniro

### Fixed

- A question card Geniro could no longer take an answer for says it is no longer waiting, instead of claiming the turn ended
- An agent that tries to publish an artifact Geniro refuses is told it failed, on every agent, so it fixes the artifact
- Closing a chat no longer leaves short timers running in the background

### Internal

- Steadier tests for the renderer start-up, the monitor delivery and the saved-login check, and a text check that catches a lowercase product name in agent messages
