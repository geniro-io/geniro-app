### New

- **Your own machines (experimental):** keep Geniro and its agents on a Linux server of yours, working while your Mac is shut

  Install Geniro on the server by the guide, and add it in Settings → Machines. Pick it under Runs on, in a new chat, for an agent or in a saved setup, and the chat works there while it stays in your list, on your phone too. The server takes the code from the repository itself, and a chat can be read while the server is away. Open shows the server's own Geniro in a window over your SSH. Its board works on without you: autopilot, schedules and the fixing of failed checks.

- **Chats from a program (experimental):** start a chat, follow it and answer the agent from a console, a script or JavaScript

  Make a key in Settings → Access keys. A key reads chats, or runs them too; you revoke it any time. The `geniro` command comes with the app and with a server. A chat started this way shows the name of its key.

### Internal

- Agent processes, secrets, sign-in and restarts work on Linux; a second build of the app runs without a window; a container plays a remote machine for checks
