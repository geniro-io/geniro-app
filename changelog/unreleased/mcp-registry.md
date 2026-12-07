### New

- **One MCP server list for every agent**
  The MCP servers you add in Settings → MCP servers reach every Claude, Codex, Cursor and Grok agent, and code-mode scripts, so you set a server up once instead of in each CLI. Their keys are kept in the Keychain.

- **Sign in to MCP servers from Geniro**
  Servers that sign in with OAuth, such as Linear or Notion, get a Sign in button. Geniro opens the server's page in your browser, keeps the sign-in in the Keychain and renews it when it runs out. Your CLIs' own sign-ins stay as they are.

- **Move your CLIs' MCP servers into Geniro**
  After an update, and whenever you add a CLI profile that has servers Geniro does not have yet, a window walks you through them profile by profile, with a switch for each, and tells you what is still left to do. A server signed in or keyed in several profiles moves from the first one by default, so another account is never switched off by surprise.

- **Switch servers off, and get warned about duplicates**
  Turn a server off for every agent, or turn each CLI copy on or off on its own. Settings and the team page warn when an agent gets the same server twice or not at all, and say how to fix it.
