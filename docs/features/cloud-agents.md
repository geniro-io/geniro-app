# ☁️ Agents in their vendor's cloud

> Experimental, and off until you turn it on in **Settings → General → Remote work (experimental)**.

Send a chat to the cloud of its agent's vendor and shut the Mac: the agent goes on there. The chat stays an ordinary one in Geniro's list. You read the answer as it is written, write to the agent, stop it, and find its pull request in the chat.

| Agent                 | Where it works  | What it needs                                                                               |
| --------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| Cursor and Grok Build | Cursor's cloud  | An API key of your Cursor account, added in **Settings → Agent apps**. One key serves both. |
| Codex                 | The Codex cloud | Codex 0.175.0 or later, signed in with ChatGPT. No key.                                     |

- **Pick the place for one chat** in the model menu, **Runs on**. The button under the message names the cloud. The model is chosen there too, and stays for the whole conversation. Every new chat starts on this Mac.
- **Or for an agent of yours**: its own page has **Where** under **Runs on**. Its chats, its tasks and its scheduled runs then go there. Such an agent works alone: a team or another chat cannot call it.
- **It works on what is at `origin`.** Geniro pushes nothing for you. A line under the message says how many files and commits stay on this Mac, and a branch that is not at `origin` yet comes with **Push branch**. Codex takes a repository on GitHub and starts from its main branch, not from yours. A task or a scheduled run starts from the default branch, as your copy knows it: where it does not, the start is refused with the command that asks `origin`.
- **Quitting Geniro stops nothing.** The next start goes on from where you left. **Stop** is what stops the agent.
- **When the outcome is not known, the chat says so**, with a link to the vendor's page: _Not confirmed_ when nothing answered a start or a stop, _Outcome unknown_ when a Codex turn ended while Geniro was closed, _Asked a question_ when Codex waits for an answer only its page takes. Geniro never sends anything twice by itself.
- **It costs what the vendor charges your account.** Geniro shows the tokens the vendor reports. It never starts such an agent by itself over a failed check.

An agent in a cloud has your message and its own instructions, not this Mac: no files outside the repository, no Geniro tools, memory, knowledge or connections, and no permission cards. The vendor's own rules decide what it may do.

The key is kept in the Keychain and added on the Mac only. Removing it, or turning **Remote work** off, first shows the agents still at work there and stops them. It happens only once each has confirmed; when one does not, Geniro links its page so you can look for yourself.
