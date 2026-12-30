# 🖥 Your own machines

> Experimental.

Put Geniro on a Linux server of yours and your agents keep working while the Mac is shut. Run one command on the server, paste the line it prints into **Settings → Machines**, and it is there. **Open window** shows the Geniro that lives on it, with its own chats, projects, agents and settings.

- **It sets itself up.** The server installs the agent apps your Mac has, takes your git name, time zone and GitHub sign-in, and is signed in to Claude and Codex. You press **Sign in to Claude** and **Continue with ChatGPT** once; the next server asks for neither. Cursor and Grok are signed in to on each server. A window shows every step, what failed and what to press.
- **Run a chat there from your Mac.** Once a server is in the list, **Runs on** stands beside the model in a new chat, on an agent's page and in a saved setup. The chat works on the server and does not stop with your Mac. It is in your list like any other, with its cards, its queue, its changes and its pull requests, on your phone too.
- **Your code goes along.** A chat works on what its folder holds on your Mac, the commits you have not pushed and the changes you have not committed included. Nothing is pushed and nothing in your repository changes. What the server can clone it clones, and the rest comes from the Mac, so a project without a repository on the internet works too. Each chat gets a copy of its own on the branch `geniro/chat-…`. A task or a schedule with a copy of its own starts from your main branch, as on the Mac.
- **Settings files only when you say so.** `.env` files and what `.worktreeinclude` names stay on the Mac. Before the first chat of a project Geniro asks whether to take them, and keeps the answer in **Settings → Machines**.
- **Bring to this Mac.** In a chat's **Changes** one press puts the agent's work on a branch of your repository and into your folder. A file you changed meanwhile is merged when both changes fit, and otherwise stays yours and is named. Undo takes out what you have not touched since. It works from a paired phone too.
- **Readable with the server away.** Your Mac keeps a copy of such a chat. While the server does not answer you can read it, and the list says how it stood and when. A message is not taken until it is back, and stays in its box.
- **One line lets the Mac in.** It works once, for 15 minutes. With it your Mac hands the server a key made for that server alone and kept in your Keychain. The server's own SSH is the way in, and it opens no other port to the internet. `geniro devices` on the server lists the Macs let in and shuts one out.
- **Or your own SSH.** Paste an address such as `you@server` instead, and Geniro uses the keys and the `~/.ssh/config` you already have, and keeps none of them.
- **The window has the same rights as the app.** You sign in to agents, add MCP servers and change settings there as you do on the Mac. The words in it name the server.
- **Close it any time.** Agents go on without you, and a restart of the server continues the turn it cut off.
- **Its board works on by itself.** Autopilot, [schedules](scheduled-tasks.md) and the fixing of failed pull request checks run there with no window open. A merge still waits for your press.
- **Each server is checked every 15 seconds** while Geniro is open on the Mac. The list says when one does not answer, when its Geniro needs an update, and when the address suddenly leads to a different Geniro.
- **A window stays with the server it was opened on.** When the connection drops it waits, and goes on only once the same Geniro has answered again.
- **Remove** forgets the server on this Mac and takes the key back. The sign-ins the server was given are erased once no other Mac uses it; where the vendor did not confirm that one ended, a line stays under the list until you press **Done**. When the server does not answer, Geniro says that it still trusts this Mac and shows the command to run there. The server and its chats stay.

Installing it, what each sign-in covers, a phone, updates and what does not work there yet: [Geniro on your own server](../own-server.md).
