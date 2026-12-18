### Improved

- **Teams:** Stop call works on any call that is still working, not only one that went quiet, and a message typed in a working agent's panel says it reaches the agent when its current step ends
- **Chats:** a thread whose script is still waiting for a long call reads "Waiting for the result of geniro.<tool>" in its header, the chat list, the command center and the working-threads list, instead of Done
- **Chats:** where a script's late result starts the agent's next turn, a thin line says "The agent continued with the result of geniro.<tool>", so the new turn no longer follows "Turn done" unexplained
- **Agents:** an agent whose script call outlasts its CLI's tool wait keeps working on what does not need that result instead of ending its turn

### Fixed

- **Team analysis:** reading a team's pull requests fits in the time the agent's CLI waits for a tool, and the ones not read in time are named so the analysis can read them again instead of guessing
- **Command center:** a working thread's status chip in Working threads is blue, as in the chat header and the chat list, instead of the green that means done; a thread the manager started still reads Started in green
