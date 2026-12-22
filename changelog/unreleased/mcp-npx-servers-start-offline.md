### Fixed

- An MCP server started with `npx`, such as Playwright, starts from the copy already on your Mac when the npm registry does not answer, instead of being left out of the turn with "no answer in 30 s"
- When several MCP servers stop answering at once, their rows in Settings say to check your Mac's internet connection
- An agent asking about a tool an MCP server does not have no longer marks that server as not working
