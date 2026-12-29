# Geniro on your own server

> Experimental.

Geniro can live on a Linux machine of yours, without a window, and keep your agents working while the Mac is shut. You open it from **Settings → Machines** over your own SSH. There is no Geniro account and no server of ours in between.

What is on the server stays there: its chats, projects, agents and settings are its own, apart from your Mac's. A chat you start there from the Mac is in both lists.

## What you need

- A machine with Ubuntu 24.04, 4 GB of memory and 10 GB of free disk, that you reach with `ssh` by a key, without typing a password.
- A user on it for your agents, able to use `sudo` during the installation. Not `root`: Claude refuses to work without questions as root.

The machine needs no open port but SSH. Geniro listens on its own loopback address only.

## 1. Build the archive

There is no Linux download yet. Build it from this repository on your Mac:

```bash
pnpm install
node scripts/build-server.mjs --arch x64       # or arm64, for an ARM server
```

It writes `release/server/geniro-server-<version>-linux-<arch>.tar.gz`, with its own Node inside.

## 2. Install it

```bash
scp release/server/geniro-server-*-linux-x64.tar.gz you@server:
ssh you@server
```

On the server:

```bash
sudo apt install -y git procps
tar -xzf geniro-server-*-linux-x64.tar.gz
./geniro-server-*-linux-x64/install.sh
```

It ends with `Geniro is running.`, once the new Geniro has answered. From then on Geniro starts with the machine, before anyone signs in. `geniro status` says how it is.

## 3. Install and sign in to your agents

**Claude**

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

On your Mac run `claude setup-token`. It opens your browser and prints a token. Make one for this server alone, so you can revoke it alone. On the server put it into `~/.config/geniro/server.env`. Geniro does not start while anyone but your user may read that file (`chmod 600`), and never shows it in a chat's files or changes:

```bash
CLAUDE_CODE_OAUTH_TOKEN=…
```

Then `sudo systemctl restart geniro`.

**Codex**

```bash
curl -fsSL https://chatgpt.com/codex/install.sh | sh
codex login --device-auth
```

Open the page it names on any device and type the code. Device sign-in may first have to be allowed in ChatGPT's security settings. Starting a sign-in drops the one Codex had, so finish it once you began. **Settings → Agent apps → Sign in** in the server's window does the same.

Then clone a repository, for example `git clone … ~/work/shelf`. The server uses its own access to your git host: give it a key or a token of its own.

**Git and pull requests**

Agents commit there, and so does Geniro when it saves the work of a finished card. Both need a name for the commits:

```bash
git config --global user.name "Ada Lovelace"
git config --global user.email "ada@example.com"
```

Until then the machine is **Ready** and a line under the list says so. The copy of a finished card with unsaved work stays where it is.

To show, follow and merge pull requests the server needs `gh`, signed in with `gh auth login`, or `glab` for GitLab. Where one is missing or signed out, the chat shows the command to run there.

## 4. Open it from your Mac

**Settings → Machines → Add machine**: a name, and the address as you type it after `ssh`, for example `you@server` or a `Host` from your `~/.ssh/config`. **Open** shows that Geniro in a window of its own. No code is asked for: your SSH key vouches for you, and this window has the same rights as the app on a Mac.

In a new chat choose **Folder → Choose folder…** and type the path on the server, for example `~/work/shelf`.

**From the Mac itself.** In a new chat of the Mac open the model menu and choose **Runs on → your server**. Any server whose agent apps the chat needs is there. The server clones the repository your folder has as `origin` into `~/Geniro/<name>`, unless one of its projects has it already, and the chat works in a copy of its own, on the branch `geniro/chat-…`. So the server needs its own access to that repository, and the branch you start from has to be pushed.

The chat runs with the server's agent logins, MCP servers, memory and knowledge. Yours stay on the Mac. Archiving it on the Mac archives it on the server and takes its copy of the repository away, with unfinished work committed to the branch first.

Close the window, the app or the Mac whenever you like. The agents go on, and the window shows everything they did when you come back.

So does the board of the server: autopilot takes its next card, schedules run in the server's own time zone, and failed checks of a pull request go back to its agent. Nothing is merged by itself. A schedule whose time passed while the server was off is marked missed, as on a Mac.

| In the list | What it means |
| --- | --- |
| Ready | Its Geniro answers. |
| No answer | The machine or its Geniro has said nothing for 30 seconds. Geniro keeps trying. |
| Needs update | Its Geniro is too old for this app. The commands that update it stand under the list. |
| Update this app | The app on this Mac is too old for that Geniro. |
| Another Geniro | The address now leads to a different Geniro. Nothing is opened or sent. Remove the machine and add it again if that was you. |

**Remove** forgets the machine on this Mac. The machine, its agents and its chats stay as they are. Chats you started there from the Mac stay in your list to read.

## A phone

The server hands out its own page, but only on its own loopback address. Reach it through a network of yours, such as Tailscale's `tailscale serve`, or a proxy you run. Name the address it is served under in `~/.config/geniro/server.env`, exactly as the browser asks for it, and restart:

```bash
GENIRO_SERVER_PROXY_HOSTS=server.tail1234.ts.net
```

The code for the phone stands in **Settings → Phone access** of the server's window, and `geniro pair` prints it too. A phone gets the rights of a paired phone, not the owner's: it sees no code, and it cannot disconnect the Mac that owns the server.

## Programs

A program of yours can start and follow the server's chats with an access key: from **Settings → Access keys** in the server's window, or on the server:

```bash
geniro keys create "Nightly script"               # reads chats
geniro keys create "Nightly script" --right run   # starts them and answers too
geniro keys revoke "Nightly script"
```

The key is printed once. From any computer that reaches the server with `ssh` and has the `geniro` command, with or without Geniro itself:

```bash
geniro login --ssh you@server      # then paste the key
geniro chat "Which tests fail?" --agent linus --project shelf
```

The connection lasts as long as the command. The rest is in [Chats from a program](features/chats-from-a-program.md).

## Codex and its sandbox

In **Ask**, **Accept edits** and **Plan** Codex runs commands inside a sandbox of its own. Ubuntu 24.04 stops it from starting until its AppArmor profile is loaded, and every command then fails:

```bash
sudo apt install -y bubblewrap apparmor-profiles
sudo cp /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/
sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict
```

A new Codex chat says so above the message field while the sandbox does not start. **Auto** uses no sandbox and needs none of this. Inside a container without extra rights the sandbox does not start at all.

## Update

Build the new archive and repeat step 2. The chats and settings stay. A turn that was running goes on by itself after the restart.

The version before is kept until the new one has answered. If it does not answer within two minutes, the version before is started again. When the new one has already brought your data up to date, it is not: an older Geniro could damage newer data. The installer then says so and names the folder it is kept in.

## Remove

```bash
sudo systemctl disable --now geniro
sudo rm -rf /opt/geniro /usr/local/bin/geniro /etc/systemd/system/geniro.service
```

Your chats stay in `~/.local/share/geniro` and the token in `~/.config/geniro` until you delete them. Revoke Claude's token in your Claude account and sign Codex out with `codex logout`.

## Who can reach what

- Whoever can sign in to the server as your user, or as root, can read its chats and use its agent logins and its git access.
- Keys and tokens of MCP servers are kept in `~/.local/share/geniro/secrets.json`, a file only your user may read. A Linux server has no Keychain.
- A program with a **Run chats** key can do on the server whatever its agents can. Only the fingerprint of a key is kept, in `~/.local/share/geniro/access-keys.json`.
- Agents on the server act on the server only. They cannot run anything on your Mac.

## What does not work there

- The browser beside a chat, dictation, search by meaning, opening Finder and the terminal panel.
- MCP servers you sign in to with a browser. Those with a key work.
- Export of memory and deleting it for good.

## If something is wrong

```bash
geniro status
sudo journalctl -u geniro -n 50
```

One folder of data takes one Geniro. A second one started on it says that Geniro already runs there, and leaves without touching anything.
