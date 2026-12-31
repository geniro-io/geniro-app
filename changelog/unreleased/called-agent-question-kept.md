### Fixed

- **Teams:** a called agent's question now waits while the agent that called it still has a review, another call, a monitor or a usage limit to wait for, and that agent is reminded of it when it picks the work back up; before, the question was closed as soon as its turn ended, and the called agent was told to go on without the answer
- **Teams:** when a question does stay without an answer, the called agent is told that no answer is not permission, so it should leave out the step it asked about and go on with the rest; where its CLI cannot be told, it is stopped. The card in the chat says which happened
- **Chats, phone:** the line that says which agent a message woke shows that agent's name on a narrow screen instead of cutting it off, and the labels beside a long agent or thread name move under it whole instead of being cut at the card's edge
