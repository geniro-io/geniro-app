### New

- **MCP servers:** edit a Geniro server as a form or as JSON, and move it to another project or to the global list

  Every place a server is listed — Settings, a project's page and a member's MCP window — shows it as the same row and opens its details, where **Edit…** changes it as a form or as raw JSON and **Move to** puts it in one project or in the global list, keys and sign-in included, and **Add to project** gives a project its own copy with its own settings — and, if you switch it on, the same keys; a sign-in is never copied. A stored key shows as `{"secret": true}` and stays as it is unless you type a new one; an edit waits for your review before agents get it.

### Improved

- **MCP servers:** a member's MCP window groups its servers into what needs you, what is on and what is off, each row on one line with the full reason on hover or once opened, Add, JSON and refresh in its header, and one quiet line for the tools the servers add to the agent's context; a long list gets a search and a filter, and Geniro's own servers stand beside the CLI's instead of as `geniro_` copies
- **MCP servers:** a member's list that could not be read says so in one line with **Retry**, and the move window's "Turn off the CLI's own copy" band is amber while it is on
- **MCP servers:** a chat's MCP window shows Geniro's servers too, and a CLI copy Geniro runs in its place reads as off rather than asking you to sign in
- **MCP servers:** a project's page says these are Geniro's servers, marks the global ones, and opens a project server's details to change, check or delete it
- **MCP servers:** the move window uses one switch per server, says which CLI and file each server comes from, lets you send a global server to one project instead, and asks once whether to turn off the CLIs' own copies, with a checkbox per agent under it
- **MCP servers:** one server row everywhere — Settings, a project's page and a member's MCP window: its fix in one place, Edit and Delete as icons, the switch last, and a press on the row opens its details
- **MCP servers:** a server's JSON is coloured as you edit it, with the app's own code colours
- **MCP servers:** a server off for every agent keeps a working switch on a project's page and in a member's window; turning it on there asks first, since it turns it on in every project
- **MCP servers:** a member's MCP window draws its CLI servers and Geniro's servers as one list, with one row look and one state word each
- **MCP servers:** the details panel says the problem and what to press at the top, and shows the command whole with a copy button
- **Chats:** the note that some MCP servers are not working this turn is one quiet line in the feed, naming what is wrong with each

### Fixed

- **MCP servers:** a server whose command does not exist on this Mac is no longer offered for the move, and one that cannot start says the command was not found instead of "Connection closed"
- **MCP servers:** a Claude session that started without your claude.ai connectors is restarted on the next turn instead of being kept without them
- **MCP servers:** a member's MCP window counts Geniro's servers that fail or wait for a sign-in among those that need you, shows a server that is off for every agent as off, and names its tool count once
- **MCP servers:** a server's last failure reason is kept after Geniro restarts
- **Teams:** a member's panel no longer calls servers switched off in the agent's own settings "not connected"
- **Teams:** a member's panel counts Geniro's servers too, so it no longer says "No servers" while its MCP window lists some
