### New

- **Sign in to MCP servers from Geniro**
  Servers that sign in with OAuth, such as Linear or Notion, get a Sign in button in Settings → MCP servers. Geniro opens the server's page in your browser, keeps the tokens in the Keychain and renews them as they run out; your CLIs' own sign-ins are left alone.

- **Move your CLIs' MCP servers in one window**
  After the update, and whenever you add a CLI profile that has servers Geniro does not have yet, a window walks you through them — global, each project, folders without one — with a switch per profile, and ends with what you will still have to do. A server signed in or keyed in several profiles moves only from the first one by default, so another account's copy is never switched off by surprise.

- **Switch a server's Geniro side and each CLI's copy apart**
  Turn a server off for every agent from its panel without reviewing it again, and turn each CLI copy it took over on or off on its own — there or in a member's MCP window, where a claude.ai connector or a Claude plugin server can be marked as the same server. The panel and the team page say when an agent gets a server twice or not at all, with the button that settles it, and Add server offers to switch off the copies your CLIs already have.

### Improved

- **Agents find Geniro's MCP servers on their own in code mode**
  The script tool now names the servers an agent is given and how to list their tools, so a plain request like "show my Linear teams" reaches the server without spelling out a tool.

- **MCP servers remember what they offered across relaunches**
  After the app starts again, each server shows its last known state and tool count at once, without connecting; the next check or turn corrects it.

- **One name, one server when moving**
  A server found under the same name in several CLIs moves as one server unless you keep them apart, and the servers of your enabled Claude plugins are listed too.

- **A Geniro server that is not working is said in the thread**
  When a server is left out of a turn, or a CLI's own copy stays on because Geniro's is not working, the thread says so once with the way to fix it; team setup warnings name the same problems.

- **Settings → MCP servers shows what needs you first**
  Servers waiting on you come first as cards that say why, each with one button; ready servers are tiles whose details open in a side panel, where a missing or refused key is replaced and checked at once; Re-check checks them all, and one line sums up the servers your CLIs still run themselves.

- **A moved server's CLI copy goes off from the first turn after a relaunch**
  The first turn after the app starts again gives a moved server a moment to answer and then runs without the CLI's own copy; the agent is told the copy is off on purpose and Geniro's server is the same one, so it uses it instead of stopping.

- **Only key-like values are kept as keys when moving**
  An env value goes to the Keychain only when its name or the value itself looks like a key; paths, flags and plain addresses move as written, so a server without keys is ready without Copy key. The Secret box in Add server follows the same rule.

### Fixed

- **A slow MCP server no longer holds an agent's start**
  An agent starts with the tools a slow or silent server listed last while Geniro keeps trying behind it, and a server that never answers gives up after 30 seconds with a plain reason instead of five minutes.

- **A CLI server is no longer hidden because an older one had its name**
  A server counts as moved only while its CLI still defines it at the same address, team setup no longer warns about a CLI copy Geniro switches off, and a Grok member given a Geniro server is warned it may get it twice.
