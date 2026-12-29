# Geniro on your own server

> Experimental.

Geniro can live on a Linux machine of yours, without a window, and keep your agents working while the Mac is shut. You run one command there and paste the line it prints into **Settings → Machines** on the Mac. The way in is the server's own SSH: there is no Geniro account and no server of ours in between.

What is on the server stays there: its chats, projects, agents and settings are its own, apart from your Mac's. A chat you start there from the Mac is in both lists.

## What you need

- A machine with Ubuntu 24.04, 4 GB of memory and 10 GB of free disk, that you can sign in to over SSH in any way you like, by a password too.
- A user on it who may use `sudo` during the installation, or `root`. As your own user, your agents work as you. As `root`, the installer makes a user `geniro` for them, without `sudo`, because Claude refuses to work without questions as root.

The machine needs no open port but SSH. Geniro listens on its own loopback address only.

## 1. Run one command on the server

```bash
curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/main/scripts/install.sh | bash
```

**Settings → Machines → Add machine** on your Mac shows this command with the version of your app in it, so the server gets the same Geniro as the Mac. Typed as above, it installs the latest stable release.

It takes the release for the server's processor, checks it against the published checksum, installs what is missing (`git`, `procps`, `openssh-client`), lets Codex start its sandbox, and puts Geniro under systemd, so it starts with the machine before anyone signs in.

**Until a release with Linux archives is out** run this on your Mac instead, in a checkout of this repository. It builds the archive and installs it over your own `ssh`:

```bash
pnpm install
node scripts/server-install.mjs you@server
```

Both end with a line:

```text
  geniro://geniro@203.0.113.7/tqtexl.JuPtEwzJ…Iv63U.9f3Kq1…Zt0
```

## 2. Paste the line on your Mac

**Settings → Machines → Add machine**, paste, **Add**. The server is in the list under its own name; **⋯ → Rename…** changes it.

- The line works once, for 15 minutes. Whoever pastes it first gets this server, so keep it to yourself. When it was used by somebody else, yours is refused and `geniro devices` on the server shows who came in.
- A new line: `geniro connect` on the server. The one before stops working.
- When the Mac cannot reach the server by the address in the line, the window asks how you reach it. Write what you type after `ssh`. A server the Mac has met before is found by itself. You can also name the address on the server: `geniro connect --address host:port`.
- The server tries the whole way in before it prints the line. Where its SSH settings do not let a key or a tunnel through, it says which setting and prints none.

**What the Mac may do with it.** It makes a key for this server alone, kept in its Keychain, and signs in as the same user your agents work as. The key reaches no port there but Geniro's and opens none. It is a sign-in as that user all the same: whoever holds the key can run commands as them, which is how the Mac restarts and updates Geniro there.

`geniro devices` lists the Macs let in. `geniro devices remove <name>` takes the key back and signs that Mac's Geniro out; with the last Mac go the sign-ins it gave the server. Two things it cannot do: an SSH connection that is already open goes on until it ends, and a Mac that ran commands of its own there may have left another way in. For a Mac you do not trust, restart the server's SSH sessions (`sudo pkill -u <user> sshd`) and look through that user's `~/.ssh/authorized_keys`.

**By your own SSH instead.** The same field takes an address you already reach by a key: `you@server`, or a `Host` from your `~/.ssh/config`. Use it for a jump host or Tailscale SSH. Geniro then uses your `ssh`, its keys and its settings, and keeps none of them.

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

**⋯ → Open window** shows that Geniro in a window of its own. No code is asked for: the way in vouches for you, and this window has the same rights as the app on a Mac.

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

**⋯ → Remove…** takes the machine off the list, has the server erase the sign-ins this Mac gave it and takes the Mac's key back. Agents there that worked with those sign-ins stop; the chats stay. When the server does not answer at that moment, the window says **Removed from this Mac only** and shows the command to run there, `geniro devices remove <id>`, which does the rest. Chats you started there from the Mac stay in your list to read.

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

In **Ask**, **Accept edits** and **Plan** Codex runs commands inside a sandbox of its own. Ubuntu 24.04 stops it from starting until an AppArmor profile is loaded, and every command then fails. The installer loads that profile, and says so when it could not; running it again tries once more. By hand:

```bash
sudo apt install -y bubblewrap apparmor-profiles
sudo cp /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/
sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict
```

A new Codex chat says so above the message field while the sandbox does not start. **Auto** uses no sandbox and needs none of this. Inside a container without extra rights the sandbox does not start at all.

## Update

Run the command of step 1 again, or the one the Mac shows under the list when the machine reads **Needs update**, which installs the Mac's own version. The chats, the settings and the Macs let in stay. A turn that was running goes on by itself after the restart.

The version before is kept until the new one has answered. If it does not answer within two minutes, the version before is started again. When the new one has already brought your data up to date, it is not: an older Geniro could damage newer data. The installer then says so and names the folder it is kept in.

## Remove

```bash
sudo systemctl disable --now geniro
sudo rm -rf /opt/geniro /usr/local/bin/geniro /etc/systemd/system/geniro.service
```

Take the lines that end with `geniro-mac:…` out of `~/.ssh/authorized_keys` too: they are the Macs let in. Your chats stay in `~/.local/share/geniro` and the token in `~/.config/geniro` until you delete them. Revoke Claude's token in your Claude account and sign Codex out with `codex logout`.

## Who can reach what

- A Mac that was let in holds a key of its own for this server. It signs in as your user, without a terminal, reaches no port but Geniro's and opens none. Only its public half is on the server, in `~/.ssh/authorized_keys`; the other lines of that file are left as they are.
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
