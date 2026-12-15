### Improved

- The app no longer starts about a dozen CLI checks at the same moment when you come back to its window or open Settings: they run two at a time, so the short burst of CPU is gone and the results are the same.
- A project folder whose agents use none of your MCP servers no longer starts a copy of each one. A server now starts in a folder when an agent first calls it there, so with several folders open the app runs far fewer background processes and uses less memory.
