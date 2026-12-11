### Fixed

- **MCP servers:** a sign-in to an MCP server whose provider uses OpenID, such as Vercel, no longer asks you to sign in again every hour

  Geniro now asks such a provider for a sign-in that renews itself. Sign in to the server once more after this update; after that it stays signed in.
- **MCP servers:** signing out of an MCP server while Geniro is renewing or finishing its sign-in now signs it out for good
