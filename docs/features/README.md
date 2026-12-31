# Geniro features

Every feature, with a page of its own. Back to the [README](../../README.md).

## What's inside

- [**💬 Chats**](chats.md): Pick the agent, model, thinking level, context window, Fast mode (where the CLI offers it for that model), Claude Code's experimental Code mode (one script that calls many tools; set per chat, team member, project, task or saved setup, and kept for the life of each conversation) and permissions (Grok Build also offers **Checks itself**: its own reviewer approves routine tool calls and asks you about risky ones). (More on its page.)
- [**🎙 Dictation**](dictation.md): Talk instead of typing: the words appear in the field you write in, turned into text on your Mac, and nothing is sent until you send it, unless you ask for that.
- [**🧑‍🚀 Agents**](saved-agents.md): Keep the agents you work with in one list, each with its role, instructions, model and account; use the same one in chats, teams, cards and schedules, call it from any chat, and share it as a file.
- [**🧩 Teams**](teams.md): Give each member a face, a role and its own instructions. A lead takes your message; any member can call, message, question and cancel any other. The lead is marked as the lead in the member list and in the chat's Details.
- [**🏊 Agent pools**](teams.md#-agent-pools): Give one agent up to 8 setups: other accounts, models or CLIs. When one hits its usage limit, the next one takes over.
- [**📋 Task board**](task-board.md): Each card gets its own worktree and branch, or works in the current checkout when you say so, and runs a chat or a team. Autopilot works the queue, an **initiative** holds a goal an agent plans as several tasks once you approve, and a merged pull request or GitLab merge request closes the card. Each project has its own page, with standing instructions every agent run in it receives.
- [**🎨 Artifacts**](artifacts-and-sharing.md): Agents publish live HTML artifacts that open next to the chat, with audio, video, folder buttons, and answers the agent can read back. Share one as an encrypted link to a bucket you own.
- [**🃏 Rich cards**](rich-cards.md): Charts, comparisons, scorecards, image galleries, plans, questions, buttons and A2UI cards you fill in, instead of a wall of text.
- [**📄 Files agents link**](file-viewer.md): A click on a file an agent linked opens a report, Markdown, code, JSON or a log right inside Geniro, with highlighting and line numbers, and sends a video, an archive or a folder to Finder.
- [**🔬 Thread analyzer**](thread-analyzer.md): An agent studies a finished run, or a team's runs over a period you pick, shows where the time and money went and why, and proposes fixes with what each should save — including to the project's instructions. Tick the ones you like and press **Apply selected**. A **system analysis** in Settings reads every troubled thread of a period, Geniro's own analyses included, and files what Geniro itself should fix as cards on your board.
- [**📊 Usage**](stats-cost-and-cpu-ram.md): Spend, tokens, cache hits, working time, lines changed and pull requests, broken down by agent, model, project, team and chat.
- [**🧮 CPU & RAM**](stats-cost-and-cpu-ram.md): See which thread is chewing through your Mac, down to each agent's processes, stop the leftovers, and get warned before a runaway command or a full disk takes the Mac down.
- [**⚡ Saved prompts & run configs**](fast-actions-and-tidy-threads.md): Your own prompts under **+** in the message box, and saved new-chat setups you apply in one click.
- [**🗂 Folders, colours & groups**](fast-actions-and-tidy-threads.md): Every chat runs in a folder and branch you pick. Colour your threads, file them into groups and keep notes on them.
- [**🦙 Local models**](local-models.md): Run tool-capable Ollama models through Claude Code or Codex, offline if you want to.
- [**🔌 Accounts & MCP**](bring-your-own-agents.md): Named profiles for several accounts on one CLI. Keep MCP servers in Geniro once for every agent, on a page of their own in the main menu, or add, edit and toggle each CLI's own. Use skills and slash commands right in the composer.
- [**🐙 GitHub and GitLab accounts**](github-and-gitlab.md): Sign in to GitHub and GitLab inside the app, with several GitHub accounts side by side, so agents can push code and open pull requests.
- [**📱 Phone**](your-phone.md): Pair your phone on Wi-Fi and follow or steer live sessions from the couch, or from anywhere through your own tunnel.
- **⌨️ Terminal**: In-app terminal tabs. Or reopen a conversation in your own terminal with its model, profile and session.
- [**🆕 Updates and What's new**](updates.md): Pick the Stable or Beta update channel. Restart into a downloaded update from a small card, now or later. After a stable update, Geniro shows the main news of every release you skipped once, with pictures and a press to every change. The full changelog, with search and a jump to any version, is in Settings → What's new, and works offline.
- [**🔍 Review changes**](review-changes.md): Press a thread's changes chip to read everything it changed as a GitHub-style diff with line numbers and highlighting, grouped by pull request in a tree you can fold. (More on its page.)
- [**⌨️ Keyboard shortcuts**](keyboard-shortcuts.md): The same keys as Claude Code: ⌘N for a new thread, ⌘W to close one, ⇧⌘] and ⇧⌘[ to move between them, ⌘B for the chats or settings list, or the menu, ⌘J for the terminal, Esc to stop the agent. ⌘/ lists them all.
- **🧭 Look around Geniro**: Help → Look around Geniro opens a short tour over the app: each main feature as a scene on sample data, with an example and where to find it. After the update that brings it, it opens once by itself.
- [**🎓 Learn by doing**](learn-by-doing.md): The last of setup's four steps offers **Learn by doing**, already picked, beside **Start a chat**, **Make a team** and **Look around**. **Help → Practice with sample items** and **Settings → General → Practice with sample items** start it any time, and a profile that finished setup before the practice existed is offered it once, on a small card (**Not now** hides it for good). (More on its page.)

## And more

- [Scheduled tasks](scheduled-tasks.md): A project's prompt that runs by itself.
- [Slack](slack.md): Start a team with a message in Slack, and answer it there.
- [Browser](browser.md): A browser beside every chat, for your preview stands and any other page.
- [Plugins](plugins.md): Ask an agent for a block that shows something from your Mac, such as "last prod deploys", as a plain list or with a page of its own; or for one that checks something on the days you pick and writes to you what to do.
- [Goals and outcomes](goals-and-outcomes.md): Every chat and team run can say what it set out to do and whether it did it.
- [Commits marked by team members](commit-attribution.md): Every commit a team member makes can name that member, beside you as the author.
- [Messages between threads](messages-between-threads.md): An agent in one thread can tell another thread something while it works: a finding, a decision, a warning.
- [Manager and Needs you](command-center.md): Everything that waits on you in one stack of cards, and one agent that runs your threads.
- [Knowledge](knowledge.md): Long guides do not belong in instructions every run pays for.
- [Shared memory](shared-memory.md): Every agent shares one memory, whatever its CLI.
- [Search by meaning](search-by-meaning.md): Word search finds an entry only when it shares your words.
- [Lessons](lessons.md): Agents repeat mistakes from one thread to the next.
- [Bring your own agents](bring-your-own-agents.md): Geniro drives each agent headlessly through its own CLI.
- [Your own machines](machines.md) (experimental): Keep Geniro and its agents on a Linux server of yours, run chats there from the Mac, and open it over SSH.
- [Chats from a program](chats-from-a-program.md) (experimental): Start, follow and answer chats from a console, a script or JavaScript with an access key.
- [Local-first, for real](local-first.md): Geniro has **no cloud backend, no account and no telemetry**.

Also: [Install and first run](../install.md).
