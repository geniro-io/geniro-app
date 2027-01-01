### Improved

- When two requests start agents at once, the chat says who each request started and quotes both
- A chat that started agents is still called a chat when you archive it, the question names the agents that work, and its own agent keeps the name of its CLI everywhere
- **Show more** in the chat list no longer reads as more agents of the chat above it

### Fixed

- Pressing a button on a card no longer puts a message in your name, written for the agent, into the chat
- An agent whose CLI fails right after the start says why, instead of reading as stopped
- A suggestion to start agents that you wrote past is no longer marked as refused
- A start of agents that waits for your answer is no longer replaced by the question whether the chat may go on calling, and goes away once you start the agents in words
- **Retry** keeps your message as your own request, so agents it asks for start without a card again
- Words you paste as code or as a quote no longer count as asking for agents, however the code or the quote is marked
- A chat whose queued message went out as its agents were starting no longer reads as done while they work, so archiving it names them and asks first
- A queued message goes out after a lost connection also when the chat started agents meanwhile
- A review of the changes, or a press on an agent's button, that waited for the turn goes out also when that turn started agents, without waiting for them
- A note you add beside a card's button stays in sight on the folded card, and in the manager's chat it counts as your own words again
- An agent that failed gives the same reason in the chat list and in the chat
- An agent that ended without a report, or whose report opens with a table, reads the same in the chat list and in the chat
