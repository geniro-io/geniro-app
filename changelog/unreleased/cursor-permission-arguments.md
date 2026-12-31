### Fixed

- **Cursor:** a card that asks to allow a tool now shows what it will run: the arguments of an MCP server's tool, the change to a file, the command, the path or the web address; before, it often named the tool alone. When a call has no arguments, or Geniro cannot read them, the card says so
- A permission in Needs you and in the Manager's chat now says what the agent wants to do, a deletion included, as it does in the agent's own chat
- A permission shows its title and the tool's name whole, on a phone and in Needs you too
- Show details on a permission shows the arguments as they were sent in place of the readable view, no longer a second copy under it
- A permission to change a file keeps the file's name in sight when its path is long, and the chat list names that file

### Internal

- Four pull request capture tests no longer fail on a busy machine
