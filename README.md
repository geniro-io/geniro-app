<div align="center">

<img src="apps/ui/src/renderer/assets/logo.png" alt="Geniro" width="460">

### Your coding agents, working as a team — right on your Mac.

Geniro drives **Claude Code**, **Codex**, **Grok Build** and **Cursor (legacy)** through their own CLIs and your own logins. Local-first: no cloud, no account, no telemetry.

**[geniro.io](https://geniro.io)** · **[Install](#install)** · **[Features](#features)** · **[Docs](docs/features/README.md)**

<p>
  <a href="https://github.com/geniro-io/geniro-app/releases/latest"><img src="https://img.shields.io/github/v/release/geniro-io/geniro-app?style=for-the-badge&label=release&color=c17c3a" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/geniro-io/geniro-app?style=for-the-badge&color=6b8e4e" alt="Apache 2.0 license"></a>
  <a href="#install"><img src="https://img.shields.io/badge/macOS-Apple%20Silicon-111111?style=for-the-badge&logo=apple&logoColor=white" alt="macOS on Apple Silicon"></a>
</p>

<img src="docs/brand/linkedin/out/cover-1200x628.png" alt="Geniro — your coding agents, working as a team" width="100%">

</div>

<br>

## What is it

You already pay for Claude Code, Grok Build, Cursor or Codex. They are brilliant, and each one lives in its own terminal tab.

**Geniro is the desk they share.** One native window where you can:

- 💬 **chat** with any of them, each in its own folder and branch;
- 🧩 **wire them into a team** — a planner hands work to a backend agent and a frontend agent, and a reviewer checks both;
- 📋 **run a task board** where every card gets its own git worktree and an agent works through the queue;
- 📊 **see what it all costs**: money, tokens, time, CPU and RAM.

What does Geniro charge? **Nothing.** It is open source (Apache 2.0), has no server, and never asks you to sign up. Your agents keep using the subscriptions and logins they already have.

## Install

**macOS · Apple Silicon.** With Homebrew:

```sh
brew tap geniro-io/tap
brew trust geniro-io/tap # required for third-party taps on Homebrew 6+
brew install --cask geniro
```

Or download and run the install script:

```sh
curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/main/scripts/install.sh -o /tmp/geniro-install.sh
bash /tmp/geniro-install.sh
```

Updates, the first-run setup and what to do when an update fails: [Install and first run](docs/install.md).

## Features

### Teams

A team is a set of members, each one agent with its own CLI, model, role and instructions. Pick who handles your first message and that member leads, calling the others as the work needs them.
Teams are plain `*.team.yaml` files you can export, review and share, and an agent pool gives one member up to 8 setups. [Teams in detail](docs/features/teams.md).

<img src="docs/screenshots/team-page.png" alt="A team's page: its members' faces beside its runs, spend and time, the Setup, Memory and Statistics tabs, a row per member with its role and its CLI and model as a button, the stages with the members who own them, and the team instructions" width="100%">

### The run's stages

Stages are the steps every run walks, such as Plan, Build, Review and Ship, each with its goal and the members responsible for it.
The transcript shows the stage moves and each call to a member as the run goes. [Stages in detail](docs/features/teams.md).

<img src="docs/screenshots/workflow-run.png" alt="A finished team run: the lead's plan, the stage moves and each call to a member in one transcript, and the agents panel with every member's model, context, spend and time" width="100%">

### Task board

A project board for agents: write a card and hit start, or let autopilot pick up cards by itself.
Each card gets its own worktree and branch and runs a chat or a team, and it closes once its pull requests or GitLab merge requests are merged, as it does when its thread is archived. [Task board in detail](docs/features/task-board.md).

<img src="docs/screenshots/tasks-board.png" alt="The tasks board with a card open: its description, its properties and the run configuration it will use; the agent's report is on its Result tab" width="100%">

### Command center

One agent that runs every thread at work for you, and one picture of them all.
The page is a live graph of every active thread, sorted by what needs you, with the manager's chat a click away. [Command center in detail](docs/features/command-center.md).

<img src="docs/screenshots/command-center.png" alt="The command center: the manager and every active thread as a card on one live graph" width="100%">

### Cost and run analysis

Stats show spend, tokens, cache hits, agent time, lines changed and pull requests, broken down by agent, model, project and thread.
The thread analyzer studies a finished run, or a team's runs over a period you pick, shows where the time and money went and proposes fixes. A team analysis also reads the team's own instructions and offers to merge repeats, settle contradictions and shorten them, with the size of each change per role. [Stats](docs/features/stats-cost-and-cpu-ram.md) · [Thread analyzer](docs/features/thread-analyzer.md).

<img src="docs/screenshots/stats.png" alt="The Stats page: spend, agent time, threads and pull requests, cost per turn and turns, a per-day chart, where it went by agent, model, project, team and thread, and tokens and cache" width="100%">

### Your phone

Pair your phone on Wi-Fi and follow or steer live sessions from the couch, or from anywhere through your own tunnel.
It opens the same live chats, teams, board and projects as the Mac. [Your phone in detail](docs/features/your-phone.md).

<img src="docs/screenshots/phone-chats.png" alt="The chat list on a phone, grouped by project, above the bottom tab bar" width="320">

## Your agents

Geniro drives each agent headlessly through its own CLI. No SDKs and no API keys of Geniro's own: if the CLI works on your Mac, it works in Geniro.

| Agent               | How Geniro drives it                                   |
| ------------------- | ------------------------------------------------------ |
| Claude Code         | `claude -p`, streaming JSON                            |
| Codex               | `codex app-server` (JSON-RPC)                          |
| Grok Build          | `grok agent --no-leader stdio` (Agent Client Protocol) |
| Cursor (legacy)     | `cursor-agent acp` (Agent Client Protocol)             |
| Ollama local models | Through the Claude Code or Codex model picker          |

When an agent's login runs out, or an MCP server the chat's agents use needs a sign-in, the chat pins one card above the composer listing each of them — the agent, the team member and pool slot on it, the profile or the server — with a **Log in** button that signs in exactly that one, on the Mac or from your phone.

More on accounts, MCP servers and each CLI: [Bring your own agents](docs/features/bring-your-own-agents.md).

## Local-first

Geniro has **no cloud backend, no account and no telemetry**. Chats, teams and task history live on your Mac.

- The daemon listens on loopback only, with a fresh credential every launch.
- Secrets live in the macOS Keychain, never in a database or a file.
- Agent-built pages run in a sandbox.
- Geniro's own network calls are few: app updates and the public model price list.

The full list: [Local-first, for real](docs/features/local-first.md).

## Everything else

- [All features](docs/features/README.md): the index
- [Chats](docs/features/chats.md): agent, model, effort, queue, search, export
- [Agent pools](docs/features/teams.md#-agent-pools): fall back to the next setup at a usage limit
- [Scheduled tasks](docs/features/scheduled-tasks.md): a project's prompt that runs by itself
- [Browser](docs/features/browser.md): a browser beside every chat
- [Artifacts and sharing](docs/features/artifacts-and-sharing.md): live HTML pages, encrypted links
- [Rich cards](docs/features/rich-cards.md): charts, comparisons, plans, questions; set Geniro up by asking
- [Plugins](docs/features/plugins.md): blocks that show something from your Mac
- [Goals and outcomes](docs/features/goals-and-outcomes.md): what a run set out to do
- [Messages between threads](docs/features/messages-between-threads.md): one thread tells another
- [Knowledge](docs/features/knowledge.md), [shared memory](docs/features/shared-memory.md), [search by meaning](docs/features/search-by-meaning.md) and [lessons](docs/features/lessons.md)
- [Review changes](docs/features/review-changes.md): a GitHub-style diff with comments
- [Fast actions, run configurations and tidy threads](docs/features/fast-actions-and-tidy-threads.md)
- [Keyboard shortcuts](docs/features/keyboard-shortcuts.md) and [local models](docs/features/local-models.md)
- [Learn by doing](docs/features/learn-by-doing.md): a hands-on practice on sample items

## Development

An Electron app (`apps/ui`) supervises a NestJS daemon (`apps/daemon`). Setup, commands, architecture and releases: [development guide](docs/development.md).
`pnpm install && pnpm rebuild:native && pnpm dev` starts it from source.
Contributions are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[Apache License 2.0](LICENSE). See also [NOTICE](NOTICE) for attribution.

All screenshots use synthetic data from a fictional acme-web / acme-api project.

<div align="center">
<br>
<img src="apps/ui/resources/icon.png" alt="" width="72">
<br>
<sub>Made with ☕ and a lot of agents, on a Mac.</sub>
</div>
