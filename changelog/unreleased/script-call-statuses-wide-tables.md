### Fixed

- When a script an agent runs fails, each of its calls now reads the same to the agent and in the thread: failed if it never went out, unknown if it was sent and nothing came back
- A script an agent runs can no longer call a tool of an MCP server kept in Geniro that your Claude or Cursor permission rules deny, or call it without asking when they say to ask, whichever of the server's names the rule uses and also when it has a `*` in it
- A call to a tool of an MCP server kept in Geniro that the server turns down for want of sign-in or permission now reads as failed with that reason, instead of unknown
- A wide table on an artifact an agent published now scrolls inside its card on a phone instead of running past the edge and getting cut off
- A long path or link with no spaces on an artifact an agent published now wraps on a phone instead of making the whole artifact wider than the screen
- A script card no longer keeps spinning after you press Stop or its turn ends; it reads as stopped

### Internal

- Tests no longer depend on how fast or busy the machine is, and the startup tests leave no background process or throwaway profile behind
