### New

- **Your own machines (experimental):** keep Geniro and its agents on a Linux server of yours, working while your Mac is shut

  Run one command on the server and paste the line it prints into Settings → Machines. The server then sets itself up: the agent CLIs of your Mac, your git name, time zone and GitHub sign-in. You sign in to the agents you want in one window that shows what to press, in any order; one agent is enough. Claude needs it once for all your servers, the others once on each. Pick it under Runs on, in a new chat, for an agent, a task, a schedule or a whole project, and the work goes on there while the chat stays in your list, on your phone too. The chat works on the code as it stands on your Mac, unpushed and uncommitted work included, and Bring to this Mac in its Changes puts the agent's work into your folder and onto a branch. It knows what your agents know on the Mac: memory, knowledge, your rules, skills and plugins, and Geniro's MCP servers with their keys go there by themselves, and what an agent there remembers comes back. Files such as .env go along only for the projects you allow. A chat can be read while the server is away. Open window shows the server's own Geniro, over the server's SSH. A terminal opens in the chat's folder on the server, and a site its agent runs on localhost there opens in the chat's browser. While the Mac is on, the agent there works its card on your board, reads and writes to your other threads, calls your saved agents and uses the chat's browser. What it proposes to save, a schedule or a setting for example, is saved on the Mac once you approve it, and a report it writes while the Mac is away reaches the card when the Mac is back. A finished card ends its work there, a team run a crash cut off is offered to continue, and your Mac says when the server runs short of memory or disk. Chats you begin in the server's own window are in your list too. It takes the Mac's version of Geniro by itself. Its board works on without you: autopilot, schedules and the fixing of failed checks.

- **Chats from a program (experimental):** start a chat, follow it and answer the agent from a console, a script or JavaScript

  Make a key in Settings → Access keys. A key reads chats, or runs them too; you revoke it any time. The `geniro` command comes with the app and with a server. A chat started this way shows the name of its key.

### Internal

- Agent processes, secrets, sign-in and restarts work on Linux; a second build of the app runs without a window; a container plays a remote machine for checks
