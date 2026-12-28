# 🧑‍🚀 Agents

An **agent** is a person you keep: a name and a job title, a face, a role, instructions, an agent app (Claude, Codex, …) with its model, and the account it runs on. The same agent can work in a chat of its own, in several teams, on a board card and in a schedule. Agents are plain `*.agent.yaml` files on your Mac.

- **One list.** **Agents** in the sidebar opens on everyone you have: first those every project has, then **Only in acme-web** and so on. **Teams**, **Knowledge** and **Connections** are the other tabs. A card shows the face, the name with its job title, two lines of the role, and the app and model with the account when it is not the main one; on a phone the model is on the agent's own page. The search looks through names, job titles and roles (on a phone, behind the magnifier). Press a card to open the agent in a panel beside the list (a page of its own on a phone): **Edit name and role**, then a row for every setting that states its value.
- **A name and a job title.** They are two fields. With no job title, the start of the role stands in for it where a list has room for only a few words. The file keeps both in one line, "Grace · Reviewer", up to 80 characters together, and opening an agent never changes its file.
- **Change it once.** An agent's name, role, instructions and character are the same everywhere it works, so an edit reaches every team that has it, from their next run. A running thread keeps what it started with.
- **Different in one team.** A team can give an agent another model, account, backups, permissions or connections, and extra text after its instructions, for that team only. Open the agent on the team's page to do it. What the team set stands in bold with the agent's own value under it, and one reset puts everything back.
- **A copy that follows another agent.** **Make a copy that follows Grace** in the agent's ⋯ makes one that keeps only what you change: another account for one project, say. What you never touched keeps following, and what differs is bold. **Stop following Grace** cuts the tie.
- **Available in.** An agent is there in every project, or in one: then it is offered and can be called only there. An agent or a team still in use cannot be deleted or moved into a project: Geniro lists the teams, projects, cards, schedules and saved setups that name it.

## Agents in a chat

- **Start a chat with one.** In a new chat, pick an agent where you pick a CLI or a team. It brings its own model, approvals and account. The list shows five agents and five teams, then **Show all**, and the search finds any of them. Point at one to read what it does and what it runs on. On a schedule, only an agent in **Auto** starts.
- **Call one from any chat.** Tell a chat "ask Grace to review this" and it calls her, on whatever CLI she runs, and gets her report back. A chat can also look through your agents and pick one that fits. The first call of a plain chat waits for the end of its turn; a command still running holds it, and the chat says so.
- **Other agents can call it.** This switch on the agent's page is about agents calling by themselves. You can always have a chat call any agent it can see; a called agent reaches only those with the switch on. It is off for a new agent. Members of one team call each other whatever it says.
- **Bring one into a team's chat.** The lead can call an agent from outside the team, and you can add one with **Add agent** in the thread's Agents panel. It joins that chat only; the team stays as it was. In a chat that asks for approval you see a card first.
- **Never freer than the chat.** An agent called from a chat that asks for approval asks too. An agent with no account of its own works on the calling agent's account when they run on the same CLI.
- **A pause after 20 calls.** After 20 calls without a word from you a chat stops and asks whether to go on. A card run by autopilot ends its turn instead. Saved teams have no such pause.
- **Create one by asking.** "Make an agent who writes release notes" puts a card with the new agent in the chat. Nothing is saved until you press the button, and its account is yours to pick on its page.

## Sharing

**Export to a file** in an agent's ⋯ (**Export…** in a team's) writes an agent or a team to one file: the agents, what the team changes on them, its instructions and stages, and the documents you tick. A team based on another takes its base with it. Your accounts, emails on commits and pictures stay on your Mac.

**Import from a file** in the page's ⋯ opens such a file, or an older team file, and shows what is in it first. An agent you already have is not added twice; one with the same name but other settings is added beside yours, or you keep yours. Imported agents start in **Ask**, cannot be called by other agents until you allow it, and the documents wait for your review. A document keeps its handle; where another document already has it, the window says which one it gets instead. Both open the Mac's own dialogs, so they are greyed on a phone.
