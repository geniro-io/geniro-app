### Improved

- **Chats:** an agent that is only waiting for its sub-agents now says "waiting on 2 sub-agents" in the thread, its row in the list, its card and its Command center card, instead of "running Agent" or a plain "Working…", also after you reopen the thread
- **Chats:** a turn kept open for background work names what it waits on: "Waiting for 1 sub-agent" or "Waiting for 1 background command"
- **Sub-agents:** the list under the Sub-agents chip and in the side panel puts the running ones first, in the order they started, and each row shows its type, model, how long it has worked, the tokens it spent, its tool calls and its cost where known
- **Team chats:** the round Agents chip is back at the bottom right of a team chat, as it looked before: the face of whoever works in a spinning ring and how many agents work; hover it or press it for every running agent with its last messages, and press one to open its conversation

### Fixed

- **Chats:** a message you type while the agent is only waiting for its background sub-agents goes in at once instead of into the queue, as Send now already did; while it waits for sub-agents it started in the foreground, the message still queues, because Claude reads it only once they return

### Internal

- Stand scenarios with sub-agents at work, one waiting in the background, and a team whose members work, without spending a real account
