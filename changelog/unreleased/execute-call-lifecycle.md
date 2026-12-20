### Fixed

- A script step that waits on something nothing can finish now stops at once and names the line it waits at, instead of a plain error.
- A team member's question to the agent that called it now stays open when its turn ends, and its answer continues the same call, instead of the member's "I'm waiting" reaching the caller as its report.
- When Cursor won't work in a folder you haven't trusted yet, the calling agent is told the call is blocked on your trust button, and a second call to the same agent there no longer starts it again only to be refused.
- When a browser MCP server restarts between script steps, the agent is told its previous page and refs may be gone, instead of acting on a blank page.
