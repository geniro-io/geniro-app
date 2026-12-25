### Fixed

- A message you send right before an update or a restart reaches the agent, pictures included, in a chat and in a team
- After `/compact`, a message that failed to send no longer makes the agent forget the conversation
- A Codex chat stopped in its first second opens again with your next message
- **Retry** works on the first message of a chat, for example after signing the agent in
- After a dropped connection the queue goes on with the next message, and the thread no longer says Working with nothing running
- The queue no longer stops when an agent answers a message before the connection confirms it was sent
