Talk to your agents, change a team's model in the middle of a run, and review what they changed without leaving Geniro.

## Highlights

### Talk instead of typing
Press the microphone in the message field or ⌘D, or hold either while you talk, and your words appear as you speak. Nothing is sent until you send it. Speech is turned into text on your Mac by a model you download once (592 MB), so the sound never leaves it. **Settings → Voice** picks the microphone and the language, and keeps the names you want spelled your way. On a paired phone, use the microphone on its keyboard.

![Dictation settings in Settings → Voice](dictation.png)

### Change a team member's model mid-run
Press the agent chip under a team chat's message box and pick another agent, model, effort or profile, for the manager too. Any other member's card in the side panel opens the same menu. The change applies from their next turn, and your saved team stays as it is. A different profile of the same agent keeps the conversation; a different agent starts a new session that brings the conversation so far with it. A failed turn offers the same change right under the error.

![The agent menu in a team chat](team-model.png)

### Files your agents link open inside Geniro
Click a linked file and read it without leaving the chat: Markdown drawn as a page with a **Source** switch, and code, JSON, logs or diffs as highlighted, numbered lines. Copy it, show it in Finder or open it in your editor from there. Videos, archives and folders still go to Finder.

![A linked Markdown report open in Geniro](files.png)

### Review changes the way you do on GitHub
The changes screen now groups files by pull request in a tree you can fold, reads pull requests from GitHub or GitLab, and shows a blue + beside the line you point at. Your comments go to the thread's agent; nothing is posted to GitHub or GitLab. You can also review any thread's pull request from the **Pull requests** chip of the Command center's manager.

![A comment on a line of a diff](review.png)

### Teams and projects, one row per setting
A team's page shows each member once with the model they run on, then one row each for stages, instructions, memory, statistics and commit marking. A project's page shows the team as that project runs it, and **Compare with team** lists what the project changes, with a reset for each.

![A team's page](teams.png)

### Agent pages that read well on a phone
Agents build pages from Geniro's own tables, figures, cards, steps, tabs and charts, so a table too wide for a phone shows each row as a card. You can also share a page as a link from a paired phone. Pages published before keep their look.

![An agent's page on a phone](pages.png)

## Also new
- A thread opens on the first message you haven't read, under a **New messages** line, and your Mac and phone share what you've read.
- If a question closes while you're still answering it, **Send as a message** delivers your answer to the thread.
- Move a knowledge document to Global, a team or another project without copying it, or ask an agent to.
- A commit a team member makes names that member as co-author; **Settings → Git & commits** changes this.
- A task can work in your current checkout instead of a worktree of its own.
- Agents can wait for something to happen on a browser page.

## What behaves differently
- The Teams and Projects pages are laid out anew.
- The **N more** control above the message box is gone: the chips shrink to icons when they don't fit, and a press shows what one holds.
- Autopilot can no longer take its cards from Done; a project saved that way starts nothing until you pick another column.
- Knowledge documents you took off the list of new chats count as reviewed again if you wrote their text or approved it as a proposed change. Agent text you approved another way, such as by adding the document to that list or applying a recommendation, still shows as never reviewed.
- In **Ask** mode, agents no longer ask for approval to record goals or write team notes. Commands and file changes still ask.
- An agent's scripts now run your Claude hooks and follow your main checkout's local deny and ask rules, as Claude Code does.
- Geniro runs its Claude agents with GitKraken's Claude plugin off, so GitKraken no longer shows them.
- A paired phone can no longer sign your agents' accounts out.
- Grok's `/always-approve` is no longer passed to Grok.

## Improved
- Long threads and large histories open and scroll faster, without freezing Geniro while they load.
- A team call says why it failed or stopped, and a teammate's answer reaches the waiting agent by itself.
- Buttons, rows and tabs are easier to hit on a phone.
- A thread's status reads the same on every screen.
- Autopilot starts the next card within seconds.

## Fixed
- What you type or pick is kept through reloads, lost connections and edits on a second device.
- Messages, answers and approvals are no longer lost or sent twice on a poor connection.
- Stop, Retry and Resend do what they say, and a waiting question or decision shows up everywhere.
- Edits to a team or project from two places no longer overwrite each other.
- A task card is never deleted from under a working agent, and new files in its folder are kept.
- The in-app browser says why a page failed, ⌘R reloads the page rather than Geniro, and agents can't read tabs on sites you haven't approved.
- A folder you open can no longer run programs on your Mac through its git settings, or swap in its own program for your global MCP servers.
- On a phone, Back and the keyboard behave, menus open on iPhone, and buttons that only work on your Mac say so.
