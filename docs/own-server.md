# Geniro on your own server

> Experimental.

Geniro can live on a Linux machine of yours, without a window, and keep your agents working while the Mac is shut. You run one command there and paste the line it prints into **Settings → Machines** on the Mac. The way in is the server's own SSH: there is no Geniro account and no server of ours in between.

What is on the server stays there: its chats, projects, agents, memory and settings are its own, apart from your Mac's. A chat you start there from the Mac is in both lists, and works with what your Mac knows ([below](#4-the-same-memory-rules-and-tools)).

## What you need

- A machine with Ubuntu 24.04, 4 GB of memory and 10 GB of free disk, that you can sign in to over SSH in any way you like, by a password too.
- A user on it who may use `sudo` during the installation, or `root`. As your own user, your agents work as you. As `root`, the installer makes a user `geniro` for them, without `sudo`, because Claude refuses to work without questions as root.

The machine needs no open port but SSH. Geniro listens on its own loopback address only.

## 1. Run one command on the server

```bash
curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/main/scripts/install.sh | bash
```

**Settings → Machines → Add machine** on your Mac shows this command with the version of your app in it, so the server gets the same Geniro as the Mac. Typed as above, it installs the latest stable release.

It takes the release for the server's processor, checks it against the published checksum, installs what is missing (`git`, `procps`, `openssh-client`, GitHub's `gh`), lets Codex start its sandbox, and puts Geniro under systemd, so it starts with the machine before anyone signs in.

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

**What the Mac may do with it.** It makes a key for this server alone, kept in its Keychain, and signs in as the same user your agents work as. Of the server's ports the key reaches only those of its own `localhost`, where Geniro and the sites your agents run answer, and it opens none. It is a sign-in as that user all the same: whoever holds the key can run commands as them, which is how the Mac restarts and updates Geniro there.

`geniro devices` lists the Macs let in. `geniro devices remove <name>` takes the key back, signs that Mac's Geniro out and ends what its user allowed the chats there ahead of time; with the last Mac go the sign-ins it gave the server. It says which of them it could not erase; the same command with the id tries again. A sign-in whose vendor did not confirm that it ended is listed under `geniro devices` with the way to end it, until `geniro devices done <sign-in>` or until it is signed in again. Two things it cannot do: an SSH connection that is already open goes on until it ends, and a Mac that ran commands of its own there may have left another way in. For a Mac you do not trust, restart the server's SSH sessions (`sudo pkill -u <user> sshd`) and look through that user's `~/.ssh/authorized_keys`.

**By your own SSH instead.** The same field takes an address you already reach by a key: `you@server`, or a `Host` from your `~/.ssh/config`. Use it for a jump host or Tailscale SSH. Geniro then uses your `ssh`, its keys and its settings, and keeps none of them.

## 3. It sets itself up

Once the server is in the list, your Mac gets it ready. The window **Set up <name>** shows how far it is and lists the sign-ins. The setup goes on when you close it. **⋯ → Setup and sign-ins…** opens it again. On a paired phone **Sign-ins** shows the same without the buttons. In a chat on the server the phone has them: the sign-in its agent needs stands above the message box, opens the vendor's page on the phone, takes the code it shows, and is for that server only. A sign-in begun on the Mac or in another chat is finished or cancelled where it was begun, and everything else of the setup stays on the Mac.

**What Geniro does by itself:**

| Step                      | What happens                                                                                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent CLIs                | The server installs the agent CLIs your Mac has, each with its vendor's own installer.                                                                         |
| Git name and time zone    | The server takes the name and email your Mac's git signs with, unless it has its own, and shows and schedules everything in your Mac's time zone and language. |
| Rules, skills and plugins | Your own instruction files, skills, agents, commands, plugins and some settings of your agent CLIs.                                                            |
| Memory and knowledge      | What agents remember and the documents they read go to the server, and what an agent there writes down comes back.                                             |
| MCP servers and keys      | The MCP servers you keep in Geniro, with their keys.                                                                                                           |

**What you sign in to**, in any order. Leave out what you do not use: with one agent signed in and the steps above done the server is **Ready**. No page opens in your browser until you press.

| Sign-in      | What happens                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude       | **Sign in** on its line, once for every server. It makes a token for a year, kept in your Keychain and given to every server you add. Geniro offers a new one 30 days before it ends. |
| Codex        | **Sign in** on its line opens ChatGPT, once on each server. Each has a session of its own, which it renews by itself.                                                                 |
| Cursor, Grok | Once on each server: they have no sign-in that several machines can share. The page opens on your Mac, for both on cursor.com.                                                        |
| GitHub       | **Sign in** on its line, once for every server: type the code it shows on the GitHub page. This sign-in is for your servers alone, so they work with the Mac shut.                    |
| GitLab       | Nothing to press where your GitLab is 19.2 or newer, gitlab.com among them: each server gets a token of its own. Else **Sign in** and a code, once on each server.                    |

Each sign-in is one line with its own **Sign in**, and what there is to say about it stands under that line. A second server asks for no sign-in to Claude, GitHub or, where it makes tokens, GitLab. What failed says why and has **Try again**, and the others go on without it. When your browser did not open, open the page again or copy its link. A sign-in that ended says so in the list; renew it, or press **leave it** when you no longer use that agent there.

**A sign-in of its own.** What the Mac gives does not cover everything: Claude works there without the connectors of claude.ai, Codex without the connectors of ChatGPT and without making pictures. Open **⋯** on the agent's line and press **Sign in on this server only** for Claude, or **Sign in with the Codex CLI**, to sign in on that server itself. From then on it uses that sign-in and not the one from the Mac. What you switched off for every agent on the Mac, under **From your Claude account** or **Apps in ChatGPT**, stays off in the chats you start from the Mac, whichever sign-in the server uses.

**GitHub.** Your servers share one sign-in of their own, of the account **Settings → Integrations** uses by default when you chose one. The login `gh` works by on your Mac never goes to a server, whatever kind it is. The servers' sign-in shows in GitHub as one more sign-in of **GitHub CLI**.

**GitLab.** The line is there when `glab` on your Mac is signed in to a GitLab, and covers every GitLab server it knows. For each of your servers Geniro creates an access token in your account, named `Geniro server …`. GitLab mails you about each new token. It reaches the code, merge requests, issues and pipelines of your projects, and no settings, members, keys or other tokens. It lasts up to a year, and Geniro replaces it 30 days before the end. A GitLab older than 19.2, or one whose administrator forbids such tokens, asks for a code on each server instead; that sign-in has your full access there. For full access elsewhere open **⋯** on the line and press **Sign in on this server only**. The login of `glab` on your Mac never goes to a server, an access token you gave it included. A sign-in made on the server itself, by a code or in its terminal, is the server's own: Geniro neither renews nor ends it. Geniro puts GitLab's own `glab` on the server when it lacks a recent one. A certificate of your own company, another address for the API and a second account on one GitLab are not taken along: run `glab auth login` there.

**Several GitHub accounts.** A server is signed in to one. A chat from the Mac works as the account its project uses there. When the server is signed in to another one, GitHub refuses that chat's agent and the chat says why, so nothing is pushed under the wrong name. Run `gh auth login` on the server as the account the chat names.

**When OpenAI refuses.** Not every ChatGPT account may be used this way: [OpenAI names Plus and Pro](https://developers.openai.com/siwc/quickstart), and a workspace may forbid it. When OpenAI refuses the first answer, the same browser tab goes on to its page once more, and OpenAI says there what the account lacks, or lets it in. Then press **Cancel** in Geniro and choose **Sign in with the Codex CLI** under **⋯**, which asks for no such permission and is offered under a refused sign-in too. When OpenAI says that the account may never be used this way, that button is all the line offers. A Codex chat begun with one way of signing in cannot go on with the other: start a new one.

**What is sent.** The sign-ins above, your git name and email, your time zone and language, and what the [next part](#4-the-same-memory-rules-and-tools) names, the keys of your MCP servers with it. It all goes to the server over its SSH, and the sign-ins and keys stand there in a file only your user may read. Whoever can sign in to the server as your user, or as root, can use them: add only a server you trust.

**By hand.** What you set on the server yourself is left alone. `claude`, `codex login --device-auth` and `gh auth login` work there as anywhere, and a token of your own can stand in `~/.config/geniro/server.env` (`chmod 600`, then `sudo systemctl restart geniro`):

```bash
CLAUDE_CODE_OAUTH_TOKEN=…
```

`glab auth login` works there too, and Geniro leaves that sign-in alone.

Do not end **GitHub CLI** in GitHub or **GitLab CLI** in GitLab to cut off one server: that signs your Mac out too. Remove the server instead.

## 4. The same memory, rules and tools

A chat you start there from the Mac works with what a chat on the Mac works with. Geniro asks no question about it and there is nothing to press: it goes when the server is added and again whenever it changes. The steps in **Set up <name>** say how far it is. A chat waits up to 20 seconds for it; when not all has come by then, the chat says what is missing and starts. Where the server differs from your Mac, a row says in how many things and names them on a press.

**Memory and knowledge.** The global entries, and those of a project once a chat of it runs there. Other projects' stay on the Mac. What an agent on the server saves or changes comes back while the Mac is open, or the next time it is, and is treated as an agent's write on the Mac: your review setting holds for it. When both sides changed one entry, yours stands and the other waits for you, a memory under **Conflicts** and a document as a proposal. A document deleted there is archived on the Mac. While memory is off on the Mac, or agents may not write knowledge, what the server has stays there and a row says so. A document goes as it stands now: its earlier versions and the names it had before stay on the Mac, so an old link to it, or bringing back a version, works on the Mac only.

**Rules, skills and plugins.** From the Mac to the server, never back:

| App    | What goes                                                                                                                                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude | `CLAUDE.md`, rules, skills, agents, commands and output styles; the list of your plugins, which Claude on the server then installs from their own marketplaces; of its settings the model, effort, language, output style, thinking and permission rules |
| Codex  | `AGENTS.md`, skills, prompts and command rules; the model and seven more settings                                                                                                                                                                        |
| Cursor | Rules, skills, agents and commands                                                                                                                                                                                                                       |
| Grok   | Nothing: it keeps no such files of yours                                                                                                                                                                                                                 |

They lie on the server where that app keeps them, in `~/.claude` for example, so its own chats and your terminal there use them too. A file that stood there before is put aside and comes back when the Mac is removed. One changed on the server stays changed there until you change yours. Hooks, the `env` of a settings file, permission rules that name a folder of the Mac or hold a key, files whose name says they hold a secret, and plugins from a folder on the Mac do not go. Geniro does not read your texts for secrets: a key written inside `CLAUDE.md` or a skill goes with it. Where your own files there are links, into a repository of dotfiles for example, Geniro writes a setting through the link, as the app itself does.

**How many agents work at once.** The number set in Settings on your Mac holds for its chats on the server too, and a change holds at once. A server never works more of them than it can. How agents reach Geniro's own tools, by scripts or one by one, is taken from your Mac too.

**Two Macs on one user of a server are not kept apart.** Each has a memory and MCP servers of its own there, but the folders of the CLIs are one: where the Macs differ, the one that came first wins, and the other's window says so. Rules, permission rules and plugins of one work in the chats of the other. For two people use two servers.

**MCP servers and keys.** All you keep in Geniro, with their keys, at once. Of a server you signed in to with a browser only the short pass goes, never what renews it: your Mac sends a new one while it is open, and with the Mac shut such a server works until the pass runs out, often within the hour. A server that starts a program needs that program there: one that is missing is named. A key inside an address or an argument goes too, in a file only your user may read there, but the program's command line shows it to that user. Servers at an address of your own network are refused there, and so are those reached by a name without https: on another network that name may lead to someone else. Those kept in the settings of a CLI stay on the Mac and are named: move them to Geniro to have them there. You change servers on the Mac only.

## 5. Open it from your Mac

**⋯ → Open window** shows that Geniro in a window of its own. No code is asked for: the way in vouches for you, and this window has the same rights as the app on a Mac.

In a new chat choose **Folder → Choose folder…** and type the path on the server, for example `~/work/shelf`.

**From the Mac itself.** In a new chat of the Mac open the model menu and choose **Runs on → your server**. Any server that has the CLIs the chat needs is there. The server clones the repository your folder has as `origin` (over HTTPS, when that is an SSH address of a GitLab the server is signed in to; no other GitLab is told the name of the project) into `~/Geniro/<name>`, unless one of its projects has it already, and gets from the Mac what `origin` does not have: commits you did not push and changes you did not commit. A folder it cannot clone comes from the Mac whole. The chat works in a copy of its own, on the branch `geniro/chat-…`.

**`.env` and other settings files** stay on the Mac until you say otherwise, also those you staged and did not commit: Geniro asks before the first chat of a project. The answer is for that project on every server of yours, later files of that kind included, and **Settings → Machines** keeps it. They go beside the code: no commit Geniro makes there holds them, and the agent is told to commit none. The agent is told which files stayed. A paired phone gets no names of files in a folder where no chat was started yet: it says that nothing was checked and lets you start without them or cancel and start on the Mac. Sign-in files of the CLIs, your keys and Geniro's own data never go, asked or not: they are named as left, and a chat does not start from commits that hold one. Uncommitted files over 500 MB in all, large files kept with Git LFS that were committed and not pushed, and repositories inside the folder do not travel.

**A paired phone counts as you.** It can start a chat on a server in any folder of your Mac, also one no chat was started in before. The code of that folder goes to the server then, uncommitted changes included, with no question on the Mac. The settings files above are still asked about on their own. Pair only a phone you would let work on the Mac itself.

**The board, schedules and the manager work with chats there.** **Runs on** stands on a task, a schedule and a project as well. A task and a schedule that say nothing go where their agent works, then where their project does; **This Mac** keeps them here. The manager starts a thread there when you name the server, with an agent, a team or a CLI. While the server says that such a chat waits on you, or has a monitor, a command or a sub-agent out, autopilot keeps its slot and its schedule starts no second run. A run whose server does not answer or needs an update is skipped with the reason, and does not count toward the three failures that pause a schedule. A first start that waits for your code to get there holds up no other card and no other schedule. A card and a schedule's history name the branch the server works on.

**The work comes back** with **Changes → Bring to this Mac**: onto the branch `geniro/chat-…` of your repository and into the folder the chat was started in. What you changed there in the meantime is merged or, where the two do not fit, left as it is and named. Your current branch and what you have staged are not touched, and Undo takes out the files you have not touched since. What a program still wrote into a file that Bring had replaced is not lost: the next Bring or Undo, or deleting the chat, puts that file into `.geniro-kept-…` in your folder. When another folder stands where the chat was started, nothing is written. Putting it into the folder needs git 2.38 or newer on the Mac; with an older one you get the branch.

**As in a chat on the Mac.** **Analyze chat** runs in the folder of the Mac the chat was started in; for a chat begun in the server's own window you choose one. Plugins of the project stand and run in that same folder on the Mac, and nothing of them runs on the server; where the folder is gone, a line says so instead. **Details** shows how the chat works, the repository it was taken from, and Geniro's MCP servers, and its switches of a CLI's MCP servers act on the server. Your **Suggested replies** and **Fix pull requests** switches hold for it too, and a suggestion taken or hidden goes away on every device. When the server still needs a sign-in for the chat's agent, the step stands above the message box before any turn has failed; a paired phone reads it, and the sign-in is pressed on the Mac. **Account** names the server: its own sign-ins are what the chat runs on. An agent can still look at a page before it publishes it: your Mac draws it, and while the Mac is away the agent is told so and goes on.

A path the agent names in its text is a path of the server's. A press on it opens a text file or a picture from there, and copies the path of anything else; it never opens a file of your Mac that has the same name.

**A terminal.** ⌘J in such a chat opens the server's shell in the chat's folder, and **Continue in terminal** in **Details** opens the agent's own app there with this conversation. It is your Mac's `ssh`, so a dropped connection ends it, as it does any other.

**A site the agent runs there.** `http://localhost:3000` in the chat's browser is the server's port 3000, and links to it in the chat open there. Your phone does not reach it, as it does not reach one on your Mac. The rest of the public internet opens from your Mac as usual. Addresses of your Mac and of your home network, a router or a NAS for example (also by the public IPv6 address it may have), do not open in the browser of such a chat: open those in your own browser.

**What its agent uses of your Mac.** The board, your chats and threads, your saved agents and the browser beside the chat are the Mac's, so the Mac answers for them while it is on and the server answers it: the agent works its card and reports on it, pictures included, files cards, searches your chats, writes to another thread and calls a saved agent, all as an agent on the Mac does, with the same questions to you. The browser is the one of that chat alone, with none of your other sign-ins. While the Mac is away the agent hears that within ten seconds and goes on without it. A schedule, a project or a setting it proposes on a card is saved on your Mac once you approve it there.

**Chats begun in the server's own window** stand in the list of your Mac as well, up to 200 of the last ones that are not archived, with the machine as their place and no project. They go on from either side. They keep the server's own memory, board and MCP servers. One whose copy you took off the list with **Remove from this Mac only** does not come back by itself; it stays in the server's own window.

**A chat there behaves like one on your Mac.**

- A team run that a crash or a hard stop on the server cut off is listed on your Mac in the same [window](features/updates.md#after-a-crash) as the Mac's own, to continue or not.
- **Got it** puts a decision away on the server too. When the server does not answer, that happens once it answers again.
- A message between it and another chat reads as one between two chats of the Mac, with **Awaiting reply** and the message an answer replies to. The manager is told when it finishes, also when it started and finished with no connection, and, while the server says nothing, how long it has not answered.
- Its tool calls count in **Usage**.
- When the server runs short of memory or disk, or a chat there takes too much, your Mac [warns you](features/stats-cost-and-cpu-ram.md) and names the server.
- Once its card is finished, what the chat left running on the server is stopped and its worktree there is removed, with unfinished work committed to the branch first. Writing in the chat, or **Bring to this Mac**, brings the worktree back. A chat you attached a card to keeps its worktree.

The chat runs with the server's agent logins, and with the memory, knowledge, rules and MCP servers of your Mac. Archiving it on the Mac archives it on the server and takes its copy of the repository away, with unfinished work committed to the branch first. When a settings file that came from the Mac was changed on the server, the copy stays there, since no commit may hold the file: take the chat out of the archive to work with it, or find the copy in the server's own window under **Settings → Storage**.

Close the window, the app or the Mac whenever you like. The agents go on, and the window shows everything they did when you come back.

So does the board of the server: autopilot takes its next card, schedules run in the server's own time zone, and failed checks of a pull request go back to its agent. Nothing is merged by itself. A schedule whose time passed while the server was off is marked missed, as on a Mac.

| In the list           | What it means                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Setting up · 3 of 5   | Geniro's own steps are under way.                                                                                            |
| Needs you             | A step failed or needs a press, or a sign-in ended. **Set up** beside it shows which.                                        |
| No agent signed in    | Everything is there but a sign-in. One agent is enough.                                                                      |
| Ready · Claude, Codex | A chat can start there, with the agents it names.                                                                            |
| No answer             | The machine or its Geniro has said nothing for 30 seconds. Geniro keeps trying.                                              |
| Needs update          | Its Geniro is too old for this app. The commands that update it stand under the list.                                        |
| Update this app       | The app on this Mac is too old for that Geniro.                                                                              |
| Another Geniro        | The address now leads to a different Geniro. Nothing is opened or sent. Remove the machine and add it again if that was you. |

**⋯ → Remove…** takes the machine off the list and takes the Mac's key back. The server's copy of this Mac's memory, knowledge, MCP servers and keys goes with it, and so do the rules and skills it laid there, unless they were changed on the server. What you allowed the chats there ahead of time ends. What chats there wrote is fetched first; what your Mac could not get is named, stays on the server under `homes` in Geniro's folder there, and comes once you add the server again. The sign-ins the server was given are erased only when no other Mac uses it: agents there that worked with them then stop. With two Macs the server works by the sign-ins of the one that gave them first; the other's window says so, and its own go there once those stop working or that Mac is removed. The chats stay.

Erasing is not the same as ending. The ChatGPT sign-in is the server's own, so Geniro also asks OpenAI to end it; when OpenAI does not confirm, a line under the list says so, with where to end it, until you press **Done**. The GitLab token made for that server is revoked from your Mac, even when the server does not answer; while GitLab does not confirm it, a line under the list names the token and Geniro tries again. The sign-ins to Claude and GitHub are one for all your servers, so Geniro does not end them, and your Mac's own logins are never touched. A sign-in made on the server itself stays there; for GitLab the window names it before you press **Remove**, with the command that signs the server out. When the server does not answer at that moment, the window says **Removed from this Mac only** and shows the command to run there, `geniro devices remove <id>`, which does the rest. Until you run it, chats there may still go by what you allowed them ahead of time, as long as that lasts; the Manager's **Permission** names them. Chats you started there from the Mac stay in your list to read; one that was still working there reads as stopped, and its card goes back as after **Stop**.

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

The server follows your Mac. When Geniro on the Mac is newer, the Mac asks the server for that very version, and the server installs it itself: no password, no command. It waits until no agent works there, looks once more when the new version stands ready to start, and starts no turn from then on; an agent at work all that time puts the update off. A service that runs but gives no answer is left running, and the list says so. Only when the two could not work together at all does it go at once, and a turn that was running then goes on by itself after the restart. **Settings → Machines** reads **Updating** meanwhile. The chats, the settings and the Macs let in stay. With two Macs the newer one decides.

An update that failed is not tried again with the same version: the list says why and shows the command that installs it by hand, which is also the way for a server from before this. `geniro update <version>` on the server does the same as the Mac.

The installer sets up a small root service for it, `geniro-update`. It takes one thing from the user your agents work as, a version number, and installs only a newer release of Geniro itself: the archive of that version for this processor from Geniro's own releases, checked against the checksum published with it. A link to anywhere else is never followed. To update by hand only: `sudo systemctl disable --now geniro-update.path`. A later installation leaves it off.

The version before is kept until the new one has answered. If it does not answer within two minutes, the version before is started again. When the new one has already brought your data up to date, it is not: an older Geniro could damage newer data. The installer then says so and names the folder it is kept in.

## Remove

```bash
sudo systemctl disable --now geniro geniro-update.path
sudo rm -rf /opt/geniro /usr/local/bin/geniro /etc/systemd/system/geniro.service /etc/systemd/system/geniro-update.* /var/lib/geniro
```

Take the lines that end with `geniro-mac:…` out of `~/.ssh/authorized_keys` too: they are the Macs let in. Remove the server on every Mac first: with the last one the server erases the sign-ins it was given and Geniro asks OpenAI to end its ChatGPT sign-in; it says when OpenAI did not confirm. Your chats stay in `~/.local/share/geniro` until you delete them. Claude's token is one for all your servers; end it in your Claude account when a server was not yours alone.

## Who can reach what

- A Mac that was let in holds a key of its own for this server. It signs in as your user, with a terminal when you open one in the app, reaches the ports of the server's own `localhost` alone, and opens none. Only its public half is on the server, in `~/.ssh/authorized_keys`; the other lines of that file are left as they are.
- Whoever can sign in to the server as your user, or as root, can read its chats and use its agent logins and its git access.
- Keys and tokens of MCP servers, and the sign-ins your Mac gave, are kept in `~/.local/share/geniro/secrets.json`, a file only your user may read. A Linux server has no Keychain.
- A program with a **Run chats** key can do on the server whatever its agents can. Only the fingerprint of a key is kept, in `~/.local/share/geniro/access-keys.json`.
- Agents on the server run on the server only: no command, file or folder of your Mac is open to them. What they can do is what [stands above](#5-open-it-from-your-mac): read your saved chats and your board, and write to a thread of your Mac, whose agent then works on it there. Whoever controls the server can do that too, for as long as it has a chat of your Mac.

## What does not work there

- In the server's own window: the browser beside a chat, dictation, opening Finder and the terminal panel. A chat you started from the Mac has its terminal in the app on the Mac.
- Search by meaning. An agent in a chat from the Mac searches your Mac's chats with the Mac's own search.
- For chats started from the Mac: a card that saves a schedule, a team, a plugin, a project or a setting is approved in Geniro on the Mac and saved there. The server's own window shows it without its button.
- For chats started from the server's own window: MCP servers you sign in to with a browser. Those with a key work.
- For chats started from the Mac: earlier versions of a knowledge document, and how often an entry was read there does not count on the Mac.
- Slack. It is connected on your Mac alone, and a team a Slack message starts works on the Mac.
- Choosing between several GitHub accounts in the server's own window: `gh` there keeps its sign-ins in a file, and Geniro can choose only those kept in a Keychain. The account `gh` works as is the one that is used.
- What you switch off for your accounts while the server does not answer reaches it when it is back. A turn that goes on there until then keeps what it was allowed.
- Export of memory and deleting it for good.

## If something is wrong

```bash
geniro status
sudo journalctl -u geniro -n 50
```

One folder of data takes one Geniro. A second one started on it says that Geniro already runs there, and leaves without touching anything.
