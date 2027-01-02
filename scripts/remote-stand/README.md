# A machine of your own, played by a container

A Linux machine for `Settings → Machines` and `docs/own-server.md`, on this Mac's Docker: Ubuntu 24.04 with systemd, an SSH server, the real Claude Code and Codex, and a model that answers from a script. No account, no key and no cloud.

```bash
node scripts/build-server.mjs --arch arm64                                    # release/server/geniro-server-<version>-linux-arm64.tar.gz
node scripts/remote-stand/remote-stand.mjs up one --archive release/server/geniro-server-0.1.0-linux-arm64.tar.gz
node scripts/remote-stand/remote-stand.mjs up two --port 2223 --memory 2g      # a second machine
node scripts/remote-stand/remote-stand.mjs list
node scripts/remote-stand/remote-stand.mjs down one
```

`up` prints one JSON line: the container, its SSH address, the folder of the `ssh` that reaches it and, with an archive, the line to paste into **Add machine** (it works for 15 minutes; `geniro connect --json --address 127.0.0.1:<port>` there makes another). `--bare` is a machine as it is rented out: `root` alone, without git, agents or a model. Start the Mac stand with that folder first on `PATH`:

```bash
PATH="$HOME/.geniro-stands/remote/bin:$PATH" node scripts/stand/boot.mjs <worktree> --built
```

The key pair, the known hosts and that `ssh` live in `~/.geniro-stands/remote/`. Your own `~/.ssh` is never read.

## The whole way in one run

```bash
node scripts/remote-stand/line-flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

One command on a bare machine, one line on the Mac: `scripts/install.sh` through a pipe (only the download is played), the line pasted into the real app on a stand, a line used twice, one past its time, one with another host key, a new line for the same server, an sshd that lets no key in, an update to the Mac's version, one that does not start and gives way to the version before, and Remove. Run it after a change to `main/machines/own-server/`, `src/server/connect/`, the daemon's `machine-keys/`, `scripts/install.sh` or `scripts/server/`.

```bash
node scripts/remote-stand/flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

It puts up a stand of its own and goes from the installer to a turn that outlives a restart: `install.sh` under systemd, the app's own code adding and opening the machine over `ssh`, a turn of the real Claude Code cut off by `systemctl restart` while the Mac is away, and the same session finding it finished, with no message and no command twice. Then two updates from a played release: one waits for a turn that began while it came in, one at once cuts a turn off, which goes on in the new version. It ends with `ok` or the step that failed, and takes the stand down (`--keep` leaves it). CI does not run it: run it after a change to `main/machines/`, `src/server/` or `scripts/server/`.

```bash
node scripts/remote-stand/chat-flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

The same for a chat of the Mac that runs there, with the whole app on both ends: a stand of this worktree adds the server, starts a chat in a repository the server clones, compares its rows with the server's own database, opens a terminal there and goes on with the conversation in it, opens a page of the server's `localhost` in the chat's browser, has its agent file a card, write to a thread and open a page on the Mac, finds a chat begun in the server's own window, reads it while the server is away, goes on after, sends work that is neither pushed nor committed and a folder that is no repository, brings the agent's work back into the folder and takes it out again, and archives and deletes it on both. Then it lets chats there go on without the user and ends that while the server is silent, also past its time, with the server taken out of the app, with the Mac taken out of the server, and not at all where a silent server is removed. The Mac's agent apps are stubs, so only the server can answer. Run it after a change to the daemon's `machine-chats/` or `machines/`, to `main/machine-chats/` or to `main/machine-code/`.

```bash
node scripts/remote-stand/setup-flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

The setup of two servers by one Mac: agent apps, git name, clock and every sign-in. The first asks for Claude and ChatGPT in the browser and a code for GitHub, the second for nothing, and the real Claude Code and Codex answer on both. Each gets a GitLab token of its own, which is revoked when it is removed, though it answers nobody. An installer and a sign-in fail and are tried again, one server is signed in to by itself, the Mac goes away while a ChatGPT session renews, no token is found on a disk, in a log or in an argument, no login of the Mac's own `gh` or `glab` reaches a server, and Remove takes back what was given and leaves the sign-in made on the server itself. The vendors are `fake-vendors.mjs`, `fake-glab.mjs` and `fake-openai.mjs`; the installers of Cursor and Grok bring stubs. No sign-in, Keychain, `gh` or `glab` of yours is read. Run it after a change to the daemon's `machine-setup/`, to a `*-machine-login.ts` or to `v1/auth`.

```bash
node scripts/remote-stand/share-flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

What a server shares with the Mac: memory, a document, rules, a skill, a plugin, settings and an MCP server with its key go there by themselves, the real Claude Code works with them, what its agent writes down comes back, also to a Mac that was away, a new rule and a new key follow, no key is found on a disk or in a log, and Remove leaves the server as it was. The Mac's rules stand in the stand's own home, never yours. Run it after a change to the daemon's `machine-sync/`, to a `*-own-files.ts` or to `mcp-travel.service.ts`.

```bash
node scripts/remote-stand/program-flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

The same for a program: two stands of its own, a server and a machine without Geniro. There the `geniro` command of the archive signs in through that machine's own `ssh` with a key read from stdin, starts a chat, answers a question and a command, is left, watches on and has its `ssh` cut; what it was told is compared with the server's database. Run it after a change to `packages/client/`, `main/remote/api-gate.ts` or the daemon's `v1/external-api/`.

```bash
node scripts/remote-stand/board-flow.mjs release/server/geniro-server-0.1.0-linux-arm64.tar.gz
```

The same for a server nobody has a window open to: the autopilot takes cards within its limit to a pull request, a press merges one, a failed check goes back to its agent, finished copies go, unsaved work stays, a second Geniro is refused the folder, a restart, a kill and a dead daemon are survived, and schedules run or are missed. GitHub is `fake-gh.mjs`: its repositories and pull requests are the folder `~/github` there. Run it after a change to `main/background-work.ts`, `main/worktree-service.ts` or `src/server/`.

## The Docker machine is shared

Every project on this Mac runs its containers in one virtual machine.

- Never start, stop, restart or reconfigure it, never `docker system prune`, never touch a container without the label `geniro.remote-stand`.
- A stand has a memory and a processor limit, no `--privileged` and no Docker socket. `up` refuses when it would leave less than 4 GB of memory or 10 GB of disk to the others.
- Take a stand down when you are done with it.

## Agents without an account

`fake-model` answers both CLIs on `127.0.0.1:8099` inside the container. Point them at it as the user `geniro`:

```bash
# ~/.config/geniro/server.env, read when Geniro starts
ANTHROPIC_BASE_URL=http://127.0.0.1:8099
CLAUDE_CODE_OAUTH_TOKEN=any-words

# ~/.codex/config.toml
model_provider = "stand"
[model_providers.stand]
name = "stand"
base_url = "http://127.0.0.1:8099/v1"
wire_api = "responses"
```

A message drives the model, one line a step:

| Line                       | What the agent does                   |
| -------------------------- | ------------------------------------- |
| `@@ Bash {"command":"ls"}` | calls that tool with that input       |
| `@@ execute {"code":"…"}`  | calls a tool of Geniro's the same way |
| `@@ say Done.`             | answers with those words              |
| `@@ heard Be brief.`       | says whether it was sent those words  |
| `@@ slow 120`              | writes 120 words, one a second        |
| `@@ fail 529`              | answers the call with that status     |

## What it does not show

- Codex's own sandbox does not start in a container without more rights, so Ask, Accept edits and Plan are shown with a warning there and fail on the first command.
- A real sign-in, a real limit and what the vendors do to a session on a rented address.
- Losing power: `docker restart` stops the machine in order, `docker kill` cuts it off.
