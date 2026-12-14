### New

- **Stalled calls:** a teammate's call that has gone silent says so, with Resume and Stop call

  An agent that prints nothing for 10 minutes, or for 30 inside one command, now reads Stalled on its call's row, with how long it has been silent and in which command. Resume closes the silent process and goes on with the same call in the same conversation; Stop call ends it. The agent that made the call is told as well, instead of waiting on it without a word.

### Improved

- **Agents:** every agent's row and card, the lead's too, says what that agent is doing right now in the same words the thread uses: Working only while it works, else Waiting for agents, On a monitor, Waiting on a command or sub-agents, Needs your answer or Stalled, with whom or what it waits for and for how long.
- **Threads:** a team's thread no longer reads as working when the only call left is stalled; it says it waits for agents.
- **Chats on the phone:** the thread's state is always written whole in the header; the time and the cost give way when there is no room.

### Fixed

- **Calls:** the time of a team's calls could stand still for minutes after a thread was opened again; it now keeps moving.
- **Teams:** the thread's time no longer drops when a teammate's call is stopped or fails; the time it had worked stays counted.
