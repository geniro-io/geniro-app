### Improved

- When two requests start agents at once, the chat says who each request started and quotes both
- A chat that started agents is still called a chat when you archive it, the question names the agents that work, and the message box keeps the name of its CLI
- **Show more** in the chat list no longer reads as more agents of the chat above it

### Fixed

- Pressing a button on a card no longer puts a message in your name, written for the agent, into the chat
- An agent whose CLI fails right after the start says why, instead of reading as stopped
- A suggestion to start agents that you wrote past is no longer marked as refused
- A start of agents that waits for your answer is no longer replaced by the question whether the chat may go on calling, and goes away once you start the agents in words
- **Retry** keeps your message as your own request, so agents it asks for start without a card again
- Words inside a code block you paste no longer count as asking for agents
- An agent that ended without a report, or whose report opens with a table, reads the same in the chat list and in the chat
