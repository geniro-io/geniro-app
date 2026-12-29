# 🖥 Your own machines

> Experimental.

Put Geniro on a Linux server of yours and your agents keep working while the Mac is shut. **Settings → Machines** lists the servers you added. **Open** shows the Geniro that lives there in a window of its own, with its own chats, projects, agents and settings.

- **Run a chat there from your Mac.** Once a server is in the list, **Runs on** stands beside the model in a new chat, on an agent's page and in a saved setup. The chat works on the server and does not stop with your Mac. It is in your list like any other, with its cards, its queue, its changes and its pull requests, on your phone too.
- **It takes the code itself.** The server clones the repository your folder calls `origin`, with its own access to it, and gives each chat a copy of its own on the branch `geniro/chat-…`. The branch has to be pushed: a chat from one that is not is refused before it starts, and work you have not committed is not taken along.
- **Readable with the server away.** Your Mac keeps a copy of such a chat. While the server does not answer you can read it, and the list says how it stood and when. A message is not taken until it is back, and stays in its box.
- **Your SSH is the way in.** Geniro uses the `ssh` command, the keys and the `~/.ssh/config` you already have, and keeps none of them. The server opens no port to the internet.
- **The window has the same rights as the app.** You sign in to agents, add MCP servers and change settings there as you do on the Mac. The words in it name the server.
- **Close it any time.** Agents go on without you, and a restart of the server continues the turn it cut off.
- **Its board works on by itself.** Autopilot, [schedules](scheduled-tasks.md) and the fixing of failed pull request checks run there with no window open. A merge still waits for your press.
- **Each server is checked every 15 seconds** while Geniro is open on the Mac. The list says when one does not answer, when its Geniro needs an update, and when the address suddenly leads to a different Geniro.
- **A window stays with the server it was opened on.** When the connection drops it waits, and goes on only once the same Geniro has answered again.
- **Remove** only forgets the server on this Mac.

Installing it, signing in to Claude and Codex, a phone, updates and what does not work there yet: [Geniro on your own server](../own-server.md).
