Geniro is simpler: five sections instead of nine, a design made for the phone, and everything that needs you on top of your chats.

## Highlights

### Five sections instead of nine
**Chats**, **Tasks**, **Projects**, **Agents** and **Settings** are the whole main menu now. The Command center and its Inbox moved to the top of **Chats**. Scheduled is in **Tasks**. Teams, Knowledge and MCP servers, now called Connections, are in **Agents**. Stats is **Settings → Usage**. Tasks opens on the active work of all your projects, and most screens show less and use plainer words.

![Tasks of all projects, with the five sections on the left](sections.png)

### A design made for the phone
A paired phone has the same five sections along the bottom, menus that open from the bottom of the screen, and the button for something new within reach of your thumb. Hold a finger on a chat for its menu, or press **⋯** inside it for its details and actions. A question takes the place of the message box, so there is one thing to answer.

![Chats, Tasks and a question on a phone](phone.png)

### What needs you, on top of your chats
Questions, permissions, decisions and failed chats wait as one stack of cards above your chats, and a press opens them one at a time. The same number stands in the title bar and on the Dock icon. Right under the stack is the **Manager**, which was in the Command center: ask what needs you, or tell it "for the webhook queue take exponential" and it answers the chat that asked. Permissions are still yours to give.

![The Needs you card above the chats, and the Manager open beside them](needs-you.png)

### Your agents, in a list of their own
An agent is now someone you keep, with a name, a role, instructions, a model and an account. Use the same one in a chat, in several teams, on a task or in a schedule. Change it once and its teams follow in their next new chat, except where a team set something of its own. You can also ask a chat to call one of your agents, and share an agent as a file, as you could a team. A team can follow another and keep only what differs.

![The Agents page with one agent open](agents.png)

### Give an agent a whole goal
An **initiative** is a goal made of several tasks. An agent reads the project and proposes the tasks, their order and how to tell the goal is met. No task is created until you approve the plan. With Autopilot on, a task is ready once the ones before it are closed, and Autopilot starts it like any other: when it has a free slot and is not stopped or waiting for your usage limit. Once the last one is closed, a fresh agent goes through the conditions. Autopilot starts that run under the same rules, or you press **Check the result**. Closing the initiative is up to you.

![An initiative whose plan waits for approval](initiative.png)

### Pull requests that get fixed and merged
When checks fail or a conflict appears on a pull request a chat opened, Geniro asks its agent to fix it. Geniro tries up to three times, and calls you sooner if it cannot go on, for example when the agent finishes without pushing a fix. When the pull request is ready, press **Merge** on your Mac or phone: you see the branches, checks and reviews first, and Geniro merges through your own `gh` or `glab`. It works with GitHub and GitLab.

![The window that confirms a merge](merge.png)

### Goals that Geniro checks
Give a goal a command, such as a test run, and Geniro runs it when the agent says the goal is met. A command the agent proposes may ask for your permission first. Where no command can tell, ask for a picture or a page and confirm it yourself. While such a goal is open and not proven, no agent can record the chat as a success, and an agent has to ask before it drops a goal you typed in.

![A chat with three of its four goals proven](goals.png)

### Plugins with a page of their own
Ask an agent for a plugin and it can now have a page with charts and filters, and one figure above the message box. You see what it runs and which sites its page may reach before you approve it. A plugin can also check something at the times you pick while Geniro is open, and write what it suggests to the Manager's chat. A check that asks Claude counts against your Claude usage limit, also when the schedule starts it, and a scheduled check runs once for each project the plugin covers.

![A plugin that shows production deploys](plugin.png)

## Where things moved
- **Command center** is now on **Chats**: the Manager is the first row, and the Inbox became **Needs you**. The map, the timeline of every chat and the chat windows of that page are gone.
- **Scheduled** is in **Tasks**.
- **Teams** and **Knowledge** are in **Agents**.
- **MCP servers** left Settings and are **Agents → Connections**.
- **Stats** is **Settings → Usage**.
- **Notifications** have a page of their own in Settings.
- **Settings → Agents**, with Claude, Codex, Cursor and Grok, is **Settings → Agent apps**.
- In a chat, the side panel's tabs are one list called **Details**. Timeline is **History** there.
- New names: **Saved setups** (run configurations), **Saved prompts** (fast actions), **Phone access** (remote access), **Permissions** (approvals), **Later** (backlog), **Separate copy** (worktree) and **Results** (a team's statistics).

The search in Settings finds most settings by their old names too.

## What behaves differently
- After the update, the members of your teams become agents. Two teams with an identical member share one agent from then on, and different members with one name are told apart by the team's name. A window lists what changed and what could not be carried over, and a copy of the old files is kept.
- A project now names a team or an agent instead of holding a model and account of its own. One that had its own settings for its default team gets a team that follows the shared one. One that ran on a single agent app gets an agent of its own; if its permissions were unset or Plan, its new chats start in **Ask**.
- **New document** on the Knowledge page now starts as **Global**, which every chat in every project can read, also while you look at one project's documents. Check **Who can read it** before you save one meant for a single project or team.
- **Tasks** opens as a list of active tasks. **Display** switches it to the board on the Mac, and the filter shows later and finished ones.
- Every task has a type. A label that only repeated the type, such as Bug, came off; your other labels stay.
- For pull requests opened after the update, Geniro asks the agent to fix failed checks and conflicts without asking you first, and each try uses your subscription. Turn it off for one pull request, one chat, or everywhere in **Settings → Git and commits**.
- The places you gave cards on the Command center map are not kept. The Manager's conversation is.
- A plugin is now a folder of its own. The ones you have move into folders by themselves and keep their approval, and the old files are kept. A script of yours that writes `plugins/<name>.plugin.yaml` has to write `plugins/<name>/plugin.yaml` instead.
- Deleting a plugin keeps the data it saved, unless you tick **Also delete its saved data**. You can delete it later in **Settings → Storage**.
- The row of fast actions under a new chat's message box is gone; they are **Saved prompts** under **+**.
- A waiting question takes the place of the message box. **Write a message instead** brings the box back.
- **Settings → Instructions** no longer has the button that removed your instructions from old chats.

## Also new
- **Suggested replies:** when an agent finishes, Geniro can suggest your next message in grey, and **Tab** takes it. Nothing is suggested until you choose the model in **Settings → General**; it reads the words of the chat, and its account pays for it.
- Dictate into answers, queued messages, task descriptions and schedules. In **Settings → Voice**, a dictated message can go out by itself after 3 seconds of silence.
- Choose which events send a notification in **Settings → Notifications**.
- Ask an agent to run or delete a schedule, in a team's chat too. Nothing happens until you press the button on its card.
- Run the Manager as one of your agents. You pick the agent when you start the Manager. If you already have one, press **Start over** first: it deletes the Manager's conversation and its notes on your chats for good, and the chats themselves stay.

## Improved
- Long chats open faster and stay light while an agent writes, on the Mac and the phone.
- Setup has three steps instead of six, and each can wait.
- Open a team, a task or a document by a link, and Back returns you to where you came from.
- Naming a chat with Claude sends far less text, so it costs much less.

## Fixed
- An answer that did not reach the agent, for example because you pressed Stop, stays in the chat as **Not sent** with **Resend**. An answer with a hidden field, such as a password, cannot be resent: ask the agent to show the card again.
- A question from an agent that another agent called stays open while its caller still has something to wait for.
- On an iPhone, a question and its answer field stay in view above the keyboard.
- On a phone, a large photo or screenshot is made smaller and attached as a picture. One the phone cannot open or shrink enough still goes as a file, 25 MB at most.
- The time an agent worked is kept when Geniro stops unexpectedly.
- What you typed in a task or a project's instructions survives a reload and a quit.
- Costs of Claude agents are recorded more exactly after an interrupted turn and on Haiku with a large context.
