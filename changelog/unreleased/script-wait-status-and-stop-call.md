### Improved

- **Teams:** Stop call works on any call that is still working, not only one that went quiet, and a message typed in a working agent's panel says it reaches the agent when its current step ends
- **Chats:** a thread whose script is still waiting for a long call reads "Waiting for the result of geniro.<tool>" in its header, the chat list, the command center and the working-threads list, instead of Done
- **Agents:** an agent whose script call outlasts its CLI's tool wait keeps working on what does not need that result instead of ending its turn
