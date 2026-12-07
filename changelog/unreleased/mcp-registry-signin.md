### New

- **Sign in to MCP servers from Geniro**
  Servers that sign in with OAuth, such as Linear or Notion, get a Sign in button in Settings → MCP servers. Geniro opens the server's page in your browser, keeps the tokens in the Keychain and renews them as they run out; your CLIs' own sign-ins are left alone.

- **Move your CLIs' MCP servers in one window**
  After the update, and whenever you add a CLI profile that has servers Geniro does not have yet, a window walks you through them — global, each project, folders without one — with a switch per profile, and ends with what you will still have to do. A server signed in or keyed in several profiles moves only from the first one by default, so another account's copy is never switched off by surprise.

### Improved

- **Settings → MCP servers shows what needs you first**
  Servers waiting on you come first as cards that say why, each with one button; ready servers are tiles whose details open in a side panel; Re-check checks them all, and one line sums up the servers your CLIs still run themselves.

### Fixed

- **A slow MCP server no longer holds an agent's start**
  An agent starts with the tools a slow or silent server listed last while Geniro keeps trying behind it, and a server that never answers gives up after 30 seconds with a plain reason instead of five minutes.
