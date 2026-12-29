# 🖥 Your own machines

> Experimental, and off until you turn it on in **Settings → General → Remote work (experimental)**.

Put Geniro on a Linux server of yours and your agents keep working while the Mac is shut. **Settings → Machines** lists the servers you added. **Open** shows the Geniro that lives there in a window of its own, with its own chats, projects, agents and settings.

- **Your SSH is the way in.** Geniro uses the `ssh` command, the keys and the `~/.ssh/config` you already have, and keeps none of them. The server opens no port to the internet.
- **The window has the same rights as the app.** You sign in to agents, add MCP servers and change settings there as you do on the Mac. The words in it name the server.
- **Close it any time.** Agents go on without you, and a restart of the server continues the turn it cut off.
- **Its board works on by itself.** Autopilot, [schedules](scheduled-tasks.md) and the fixing of failed pull request checks run there with no window open. A merge still waits for your press.
- **Each server is checked every 15 seconds** while the switch is on. The list says when one does not answer, when its Geniro needs an update, and when the address suddenly leads to a different Geniro.
- **A window stays with the server it was opened on.** When the connection drops it waits, and goes on only once the same Geniro has answered again.
- **Remove** only forgets the server on this Mac.

Installing it, signing in to Claude and Codex, a phone, updates and what does not work there yet: [Geniro on your own server](../own-server.md).
