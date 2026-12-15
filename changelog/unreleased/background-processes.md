### Improved

- The app no longer starts about a dozen CLI checks at the same moment when you come back to its window or open Settings: they run two at a time, so the short burst of CPU is gone and the results are the same.
- A project folder whose agents never call one of your MCP servers no longer keeps a copy of it running. A server starts in a folder for a moment to read its tools, and stays only while an agent uses it there, so with several folders open the app runs far fewer background processes and uses less memory.
