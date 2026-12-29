### New

- **Your own machines (experimental):** keep Geniro and its agents on a Linux server of yours, working while your Mac is shut

  Turn on Remote work in Settings → General, install Geniro on the server by the guide, and add it in Settings → Machines. Open shows it in a window of its own over your SSH, with its own chats, projects and settings. Its board works on without you: autopilot, schedules and the fixing of failed checks. It is off until you turn it on.

- **Chats from a program (experimental):** start a chat, follow it and answer the agent from a console, a script or JavaScript

  Turn on Remote work in Settings → General and make a key in Settings → Access keys. A key reads chats, or runs them too; you revoke it any time. The `geniro` command comes with the app and with a server. A chat started this way shows the name of its key.

- **Agents in their vendor's cloud (experimental):** send a chat to Cursor's or Codex's cloud, shut the Mac and read the answer later

  Turn on Remote work in Settings → General. Cursor and Grok need an API key in Settings → Agent apps; Codex uses your ChatGPT sign-in. Then pick the place in the model menu of a new chat, or on an agent's own page. Quitting Geniro does not stop the agent; Stop does.

### Internal

- Agent processes, secrets, sign-in and restarts work on Linux; a second build of the app runs without a window; a container plays a remote machine for checks
