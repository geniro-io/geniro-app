### New

- **Backups:** see and change everything a backup runs with by resting the mouse on it

  In an agent's **Backups**, its model, account, permissions and MCP servers stand beside the list and can be changed right there. A press keeps them open, Tab and Enter reach them from the keyboard, and on a phone a tap opens them from the bottom of the screen. A backup with an MCP server waiting for a sign-in says so in the list.
- **MCP servers:** see which of an agent's profiles has what, and switch it for all of them or for one

  An agent's **MCP servers** opens as one window. Each server stands once and says where it is on and off, such as **Claude Work, Default, off on Claude Acme**. Its switch is for every profile that has it, the opened row has one for each, and a menu shows one profile alone. The same MCP server under different names on two profiles is one row; **Show apart** and **Same as…** put that right where Geniro guessed wrong, and **Same as…** can let an MCP server Geniro keeps run instead of the CLI's own.

### Improved

- **Agents:** what an agent needs is one short task with one button that names the account and says whether it matters now, instead of "needs signing in for backup 2"
- **MCP servers:** a chat's details show the same window for each agent of a team. A switch there is the team's own, and its open chats follow from their next reply
- **MCP servers:** what is off for an agent is now off for its backups too, unless you switch it for one profile alone
- **MCP servers:** a team that turns on what an agent has off says so in the row, and goes back to the agent's switches with one press
- **MCP servers:** connectors nobody ever signed in to are folded at the bottom and no longer count as needing you
- **MCP servers:** the **Only picked** setting is no longer offered. An agent that has it keeps it as it is: an MCP server you add later stays off for it until you press its switch
- **MCP servers:** a switch that was not saved, or an account whose MCP servers could not be read, says so at the foot of the window with **Retry**
- **MCP servers:** in a chat where you added a second agent, a switch counts in that chat only
- **MCP servers:** a missing key or a review of an MCP server Geniro keeps opens right on that server

### Fixed

- **MCP servers:** a server switched off in Claude's own settings for the project's folder no longer shows as on, and can be turned on there
- **MCP servers:** moving an agent to another CLI no longer turns on everything it had off
- **MCP servers:** turning on one server for an agent in a team no longer copies all its backups into the team
- **Agents:** saving an agent or a team keeps the fields in its file that this version of Geniro does not know
- **Agents:** an agent is no longer asked to sign its backups in to an MCP server that is switched off for it
