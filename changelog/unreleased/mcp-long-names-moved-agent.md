### Fixed

- **MCP servers:** Geniro no longer freezes, at every start too, when several of your CLIs define different servers under the same long name; each gets a name of its own
- **MCP servers:** a server moved from a CLI whose key is written as a variable, such as `${GITHUB_TOKEN}`, gets the variable's value instead of that text; when Geniro does not have the variable, the server says which one is missing and the CLI's own copy stays on
- **MCP servers:** renaming a key's variable in **Edit…** keeps the stored key instead of deleting it
- **MCP servers:** adding a server switches off every CLI copy you ticked, not just one of them
- **Agents:** chats keep working after an agent's program moves, for example when you update Node; Geniro uses the copy it finds instead of the old place
- **Agents:** a **Binary path** is saved once you finish it, with Enter, by leaving the field or with **Browse…**, and only when a program is there; typing it no longer interrupts working agents at every pause
- Installing an agent during setup no longer breaks off the sign-in that starts right after it
