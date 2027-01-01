---
description: Local-first network constraints — the thirteen kinds of outbound call geniro allows, each with its limits; the gateway's rule is lan-gateway.md
paths:
  - "apps/ui/src/main/network-lockdown*"
  - "apps/ui/src/main/navigation-policy*"
  - "apps/ui/src/main/updater*"
  - "apps/ui/src/main/update-installer*"
  - "apps/ui/src/main/download*"
  - "apps/ui/src/main/fetch-dispatcher*"
  - "apps/ui/src/main/search-model/**"
  - "apps/ui/src/main/speech-model/**"
  - "apps/ui/src/main/cli-install*"
  - "apps/ui/src/main/browser/**"
  - "apps/ui/src/main/pull-request*"
  - "apps/ui/src/main/code-account-env*"
  - "apps/ui/src/main/project-code*"
  - "apps/ui/src/main/git-info*"
  - "apps/ui/src/main/git-remote*"
  - "apps/ui/src/main/worktree-base*"
  - "apps/ui/src/main/machines/**"
  - "apps/ui/src/main/machine-code/**"
  - "apps/ui/src/main/plugin-site-admission*"
  - "apps/ui/src/main/artifact-frame-navigation*"
  - "apps/ui/src/main/reveal-path*"
  - "apps/ui/src/main/show-in-finder*"
  - "apps/ui/src/main/open-in-text-editor*"
  - "apps/ui/src/renderer/index.html"
  - "apps/ui/src/renderer/chats/use-show-in-finder*"
  - "apps/ui/src/renderer/chats/file-link*"
  - "apps/ui/src/renderer/chats/browser/chat-link*"
  - "apps/ui/src/renderer/chats/artifact-frame*"
  - "apps/ui/src/renderer/chats/use-frame-links*"
  - "apps/ui/src/renderer/chats/plugin-page-frame*"
  - "apps/daemon/src/v1/shares/**"
  - "apps/daemon/src/v1/plugins/utils/plugin-page*"
  - "apps/daemon/src/v1/plugins/services/plugin-runner*"
  - "apps/daemon/src/v1/browser/**"
  - "apps/daemon/src/v1/code-accounts/**"
  - "apps/daemon/src/v1/agents/adapters/**/*machine-login*"
  - "apps/daemon/src/v1/machine-setup/**"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/**/*plan-limits*"
  - "apps/daemon/src/v1/agents/**/polled-spend*"
  - "apps/daemon/src/v1/agents/**/pull-request-lifecycle*"
  - "apps/daemon/src/v1/agents/**/model-price*"
  - "apps/daemon/src/v1/agents/**/artifact-page*"
  - "apps/daemon/src/v1/agents/**/artifact-store*"
  - "apps/daemon/src/v1/agents/**/host-gallery*"
  - "apps/daemon/src/v1/agents/**/host-ui*"
  - "apps/daemon/src/v1/agents/**/gallery-image*"
  - "apps/daemon/src/v1/agents/**/surface-media*"
  - "apps/daemon/src/v1/agents/**/run-download-budget*"
  - "apps/daemon/src/v1/agents/**/remote-image*"
  - "apps/daemon/src/v1/task-trackers/**"
  - "apps/daemon/src/v1/mcp-registry/**/mcp-tracker-reads*"
  - "apps/daemon/src/v1/mcp-registry/**/*oauth*"
  - "apps/daemon/src/v1/mcp-registry/**/mcp-client-pool*"
  - "scripts/fetch-search-model.mjs"
  - ".github/workflows/model-assets.yaml"
  - "apps/daemon/src/v1/slack/**"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/cursor-acp.adapter*"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/cursor-acp.const*"
  - "apps/ui/src/main/agents/**"
  - "apps/ui/src/main/run-folders*"
  - "apps/daemon/src/v1/mcp-registry/**/issue-trackers*"
  - "apps/daemon/src/v1/mcp-registry/**/mcp-server-processes*"
  - "apps/daemon/src/v1/plugins/**/plugin-sites*"
  - "apps/daemon/src/v1/plugins/**/plugin-steps*"
  - "apps/daemon/src/v1/plugins/**/plugin-agent*"
  - "apps/daemon/src/v1/plugins/**/plugin-button-run*"
  - "apps/daemon/src/v1/mcp/tools/show-artifact/**"
  - "apps/daemon/src/v1/mcp/tools/show-gallery/**"
  - "apps/daemon/src/v1/mcp/tools/show-ui/**"
  - "apps/daemon/src/v1/mcp/tools/browser-shared/**"
  - "apps/daemon/src/v1/mcp/tools/browser-open/**"
  - "apps/daemon/src/v1/mcp/tools/browser-navigate/**"
  - "apps/daemon/src/v1/agents/controllers/artifacts*"
  - "apps/ui/src/main/cli-run*"
  - "apps/ui/src/main/cli-update*"
  - "apps/ui/src/main/worktree-lfs*"
  - "apps/daemon/src/v1/agents/utils/code-account-env*"
---
# Network constraints (local-first & security)

No geniro backend, telemetry, account or sync. Geniro never holds a credential of its own, never syncs user data anywhere, and never talks to a machine on someone else's say-so. Exactly thirteen kinds of outbound call are allowed; a fourteenth is a user decision.

## 1. The user's own login, the user's own data

- Pull requests: the user's `gh` (GitHub) and `glab` (GitLab, gitlab.com or self-hosted) CLIs. Geniro holds no token but the ones made for the user's own servers (below), and reads no CLI config.
  - The logins (`v1/code-accounts`): `gh auth status` and `glab auth status` list them while a screen that shows them is open. A sign-in by a one-time code runs only on the user's press, on the Mac or a paired device, inside the app and never in Terminal. Signing out is the Mac's alone (user decision), and so is an access token typed for a GitLab server: handed to `glab` once, on stdin, and never kept, logged or echoed. Only the repository's host and its `owner/name` at GitHub leave main (`project-code.ts`), never the remote's address, which can hold a password, and to a paired device only for a folder some thread works in (`isThreadFolder`, _LAN gateway_).
  - For the user's own servers, and only once one is in Settings → Machines (user decisions; `v1/machine-setup/adapters/`). Neither ever copies, renews or ends the login `gh` or `glab` of this Mac works by, a personal token that lasts for good included (user decision):
    - GitHub: one sign-in of its own for all servers, by a one-time code on the user's press, made by `gh auth login --no-expiring --scopes workflow` in a folder and without the Keychain, so that the login of the Mac is out of its reach. There is no other way for a server to get one from this Mac. A token short-lived or of another account than the one in Settings is revoked at once.
    - GitLab: geniro creates a token in the user's own account with no press, through `glab api` of this Mac: `POST user/personal_access_tokens`, one for each server and GitLab, `Geniro server <id>`, for at most 360 days, with the granular rights of `GRANULAR_SCOPES` alone (code, merge requests, work items, pipelines of the user's projects; never tokens, keys, members or settings). At most one a day for a server and host by itself, a new one 30 days before the end; one GitLab refused is replaced on a press alone. It is revoked by its number (`DELETE personal_access_tokens/<id>`) when its server is removed, whether or not that answers, and once the server answers that it holds another or none; until GitLab confirms, that is tried again every 5 minutes and Settings → Machines names it. Where GitLab makes none (before 19.2, or forbidden), the server is signed in to by a code of that GitLab on the user's press. That sign-in is the server's own, as is one its owner makes there by hand: geniro keeps no record of it and never ends it, since a session renews itself and no later token is proof that it is the same one. Nowhere is the user told to end the whole app **GitHub CLI** or **GitLab CLI**, which would sign this Mac out too. On a server, as a chat's project is first cloned there from an SSH address, each GitLab its `glab` is signed in to is asked once for any one project of its user (`GET projects?membership=true&simple=true&per_page=1`, `gitlab-web-address.ts`), whose SSH address says whether this GitLab serves the origin. The name of the chat's project, its group or its host never goes in that question; only the one GitLab so proven is then cloned from. With none proven, or more than one, the origin stays and the code comes from the Mac.
  - A project's own GitHub account, or the one chosen in Settings (`daemon-github-account.md`), is named to `gh`, never its token.
  - The review screen reads files and patches of pull requests no folder has checked out only while it is open.
  - Followed pull requests (`pull-request-follow-reader.ts`): only those a thread of this profile opened under the user's own login, while open, within one limit over all hosts. How many review threads are open is read, never their text. A GitHub branch's rules and protection are read only for the merge dialog.
  - Two writes, each only from the user's press in the merge dialog and only on the commit that dialog showed (`pull-request-merge.ts`): a merge on GitHub and a merge on GitLab. But for the tokens of servers above, `glab api` is never called with a method that writes. Never auto-merge, a merge train, a comment, an approval, a rule change, a push or a branch delete.
  - An analysis (`PullRequestLifecycleService`) reads only pull requests its analysed runs named, only while an analysis reads them or files a team card.
- The user's own `git`, against the `origin` of a repository they work in, under the login git itself uses there (credential helper, SSH key). Geniro reads and keeps none of it.
  - Pull, in the branch picker: `git pull --ff-only`, only on the user's press (`git-info.ts`).
  - A new copy for a card or a schedule run (`worktree-base.ts`; user decision, runs nobody pressed included): one `git fetch` of the default branch alone, never asking for a password. It writes `origin/<branch>` and nothing else, and never pushes.
  - The folder of a chat another Geniro of the user's starts here (item 13): the same `git fetch`, of the one branch the chat starts from, each time, and the start is refused when it fails.
- The sign-in to Codex for the user's own servers (user decision; `agents/adapters/codex/codex-machine-login.ts`): OpenAI's `auth.openai.com` and one `GET /v1/models` of `api.openai.com`, as its guide for apps on a user's own machines describes. The Mac asks only when a server of the user's is to be signed in; a server only to renew or end the session it holds. Every address is held to the vendor's origin, no redirect is followed, and no answer of theirs is logged.
- cursor's account spend (`polled-spend.service.ts`) and plan limits (`CursorAcpAdapter.readPlanLimits`): one fixed host, each account under its own login. The token is used for that request only and never stored.
  - Spend: only on its timer while cursor runs, never when idle.
  - Limits: only when a readout opens or a turn's reading is taken.

## 2. geniro's own public release metadata and artifacts

- Anonymous, from the project's own GitHub releases (`api.github.com`, `github.com`): `main/updater.ts`, `main/update-installer.ts`.
- `scripts/install.sh`, run by the user: the Mac app, or on their Linux server its archive, refused when it differs from `SHA256SUMS.txt`.
- The search model (`main/search-model/`): only the files the pinned manifest names, from its own pre-release tag of the same repository, only when the user turns search by meaning on or presses Update model, each checked against `SHA256SUMS.txt` and the manifest's sha256 before use.
- The speech model (`main/speech-model/`): the same, from its own manifest and tag, only when the user presses Download or Update.
- Hugging Face is reached only by the `model-assets` workflow (which never replaces a published file) and the dev-only `scripts/fetch-search-model.mjs`, never by the app.

## 3. An artifact page loading public libraries

- cdnjs, jsDelivr `/npm/` (not `/gh/`), unpkg and Google Fonts only (`ARTIFACT_PAGE_CSP`). `ARTIFACT_CDN_HOSTS` in `main/network-lockdown.ts` is its twin. Never add `cdn.tailwindcss.com`.
- `connect-src` stays shut and `img-src` is `data:` only.
- A link the user clicked opens in their browser without confirmation (user decision). Its address can carry the page's data out, so the page's own script must never be able to ask for one: the address comes only on the port `ARTIFACT_LINK_SCRIPT` hands the host before anything of the page runs, and the host (`use-frame-links.ts`) believes that port alone. Never take a link from a plain message, and never let anything run ahead of that script.
- A page shows a path in Finder only on the user's fresh click inside the frame (`navigator.userActivation`), never from a paired device. Anything but a plain folder is only revealed, so nothing is launched.
- A markdown link to a local absolute path opens by file type or by the agent's `open:` / `reveal:` prefix (user decision; `chats/file-link.ts`). Open in editor runs `/usr/bin/open -t` (`denyRemotely`): the default text editor, never the file's own app.
- Answers a page saves reach the daemon through its host, never from the page itself (when the host acts: `ui-artifacts.md`).

## 4. The public model price catalog

- `ModelPriceCatalog` GETs the constant `MODEL_PRICE_CATALOG_URL` with no credential or user data, at most one refresh an hour (user decision).

## 5. A CLI vendor's installer, on the user's press or on a server they added

- `curl -fsSL <url> | <shell>` with the one constant script URL of the CLI's descriptor (`main/agents/<cli>.ts` → `installer`). On a Mac never unasked. A machine the user added runs it for the CLIs this Mac has and it lacks (user decision); updating them stays the user's press.
- There too `claude plugin` installs the plugins the user has on this Mac, from the marketplaces it names (user decision). It takes a public address or one that git reaches by a key, never one with a sign-in in it.
- On a server without a `glab` that fits, and only when this Mac is signed in to a GitLab (user decision): the one release named in the code with its size and hash (`code-accounts/utils/glab-release.ts`) from `gitlab.com/gitlab-org/cli`, into `~/.local/bin` of its user, never as root. It runs only when its sha256 is the published one; a new version is a change of that file.
- `brew install` and `brew upgrade` of `gh` and `glab`, those two names alone (`CodeToolsService`; user decision), on the press of a button that names the tool, on the Mac or a paired device.

## 6. An encrypted artifact page, through the user's own CLI

- Only the AES-256-GCM envelope leaves the Mac; the key travels in the link's `#fragment` (and, for an agent's own share, in that agent's transcript: `storage-split.md`). Never upload plaintext.
- The destination is one the user added in Settings → Sharing: `gcloud`, `aws` or their own program as argv, never a shell. Geniro holds no credential and runs no host.
- Only on a press, or by an agent's `show_artifact(share: true)` while "Let agents share pages" is on (off by default). A revoke runs unattended only while `Settings.sharing.autoRevokeAfterDays` is set (off by default).
- A paired device may list shares, share a page, read a link and revoke links one at a time, for any run, only to places the Mac already holds (user decision). Everything else is desktop only (`DesktopOnlyGuard`): the config (a paired device may not write `Settings.sharing`), a place's check, a destination's sign-in, revoke-all. Accepted by decision: while agents may share, a message from a paired device can still ask an agent to share.

## 7. A gallery picture or a card's media an agent named by URL

- The daemon downloads it once, at the tool call (`utils/remote-image.ts`). The renderer never fetches: a markdown image by URL is still refused, and its CSP adds only `media-src 'self' blob:`.
- Public hosts only: every resolved address of every hop is judged at connect time (`guardedLookup`); loopback, private, link-local and reserved ranges are refused, an IP literal is judged directly.
- http(s) only, no credentials in the URL, every size, time and redirect bounded. Types judged by bytes. No credential or user data is added.
- The URL is the agent's, so outside `auto` a call naming one is put to the user (`hostGalleryDownloads`, `hostUiDownloads`).

## 8. The in-app browser

- Any address, for the user and for agents (user decision), only on the user's own press or link click or an agent's tool call.
- Tabs are `WebContentsView`s owned by main (`main/browser/`), never an iframe or `<webview>` in the renderer. Their sessions reach the network only through the loopback egress proxy (`egress-proxy.ts`); `session.defaultSession` has a proxy of its own. Never give one session the other's. The browser of a chat on a machine has a proxy of its own: `localhost` there is the machine's, over the tunnel of item 13, and of the rest only the public internet is open (user decision: the safe default): this Mac's own addresses and its home network, public addresses under the prefixes of its interfaces included, are refused at the connection, by the address a name resolved to (`reachesHomeNetwork`). No port of the Mac is opened for it.
- Outside `auto`, the first open of each new host in a chat raises a card. A host the user typed, or opened from a transcript link, is approved for that chat in main only, never one reached by a link inside a page or a redirect; the daemon still asks before an agent's own first open of it.
- Agents drive tabs only through `webContents.debugger` inside main: no remote-debugging port, no second Chromium.
- A certificate error is passed only by the user's "Continue anyway", never by an agent.

## 9. A plugin command the user approved

Mechanics: `plugins.md`.

- Run on this Mac through `/bin/sh -c` in the open thread's folder, or, for a project, in its own folder, under the user's own login. A button runs on a press or, without a screen, on the schedule the user approved with the plugin (user decision; none by default). Geniro holds no credential for it and keeps its output in memory only, but for what the button itself saves and the message it writes (`plugins-checks.md` → _What a plugin keeps_).
- Only the exact text the user approved runs, and a command's output never becomes a command: `plugins.md` → _Approval_, _Buttons_.
- Time, output and runs at once are bounded.
- Only a registered secret is masked in the output (`redactSecrets`); an unregistered one can show in the block.
- The command that checks a goal is held to the same (user decision): this Mac, the thread's folder, the user's login, only the exact text allowed, by the user or by the turn's own rules, and never on a timer (`daemon-host-tools-outcomes.md` → _Checks_).

## 10. An MCP server the user added to Geniro

Mechanics: `mcp-registry.md`.

- At whatever address the user gave, loopback and private included (user decision). Reached only for an agent's call in a turn or the user's press (Check, the check a Move, a Copy key or a new key starts, and a read of an issue tracker, below), never on a timer. Two exceptions: an agent step of an approved plugin, on its press or its approved schedule, calls the read-only tools it names (user decision; `plugins-checks.md`), and (user decision) a server whose last failure may pass by itself is tried again on its own a few times, a sign-in renewal it needs included (`mcp-registry.md` → _The gateway_).
- **An issue tracker** the user connected (Linear, Jira; user decision): the daemon itself calls that server's issue-reading tools, only on the user's press of Take tasks (its source switch, search, Load tasks and Add included; never a change of its project) or Refresh, on the Mac or a paired device. Never on a timer, at boot, on opening a board or a card, on a card's start or by the autopilot. Only the tools `ISSUE_TRACKERS` names (`McpTrackerReadsService`, the one way in). Before each call the server's file must still be the one the press began with and still on for the card's project. It writes nothing there: an issue's status and pull request link are the agent's, in its own turn.
- Only a server whose file equals its approved copy connects.
- Its own Keychain values go only to its own URL, never across a redirect to another origin (`redirectPolicy: 'same-origin'`). A command server runs from its approved command in the thread's folder (`McpServerProcesses`); a global `npx` one is found by npm in Geniro's own folder, never in the thread's (`mcp-registry.md`).
- `McpOAuthService.askSignInOffer`: one GET of the server's protected-resource metadata, no redirect, only after a 401 on a Check, a turn's call or a tracker read, and on the Sign in press.
- OAuth sign-in only on the user's Sign in press, Connect of an issue tracker included (renewal when a call, a Check or a tracker read needs it): the server's metadata (RFC 9728), then only the authorization server it names (RFC 8414: registration, token, revocation). The page opens in the user's own browser. Redirects, and what a token and a client are bound to: `mcp-registry.md` → _Sign-in_.
- Geniro's client metadata document (`site/oauth/client-metadata.json`): the daemon GETs it at most once per Sign in press, anonymously, without a redirect, only when the authorization server takes the document.

## 11. A plugin's page, to the sites the user approved

User decision. Mechanics: `plugins.md`.

- Only the hosts the plugin's approved `plugin.yaml` names under `sites`, only while that plugin is approved and on. Every other page of a plugin, a preview included, is served with no site at all.
- Two locks: the page's own policy and, on the Mac, the loopback proxy of `session.defaultSession`, which asks the daemon about each new connection and the open ones. No answer is a refusal. Never `<-loopback>` on that session. No restart: the list never goes into `host-resolver-rules`.
- The proxy refuses a `CONNECT` without a `User-Agent`. That is WebRTC's, which no CSP directive stops: without the rule an unapproved preview reaches every admitted host. Measured under Electron 45.8.2; measure again at every Electron upgrade.
- Data only, never code: the page's scripts run by the hash of the approved text, so a script fetched from a site does not run (`script-src` never gets `'unsafe-inline'`, `'unsafe-eval'` or a host).
- The frame is `credentialless`: no saved cookie of the user's goes to a site, and no referrer.
- A link the user clicks in an approved page opens any address, as in a published page (item 3), and its address can carry the page's data.
- On a paired device the page's policy is the only lock, and the device goes to the site itself. So an unapproved page is never drawn there: the device gets a picture made on the Mac.

## 12. The user's own Slack app

User decision. Mechanics: `triggers-slack.md`.

- `slack.com` and the socket address its `apps.connections.open` answers with, under the two tokens of the app, and only once the user pasted them or pressed Connect Slack. No Geniro app, client secret, server or public address: Slack never calls the Mac, the Mac holds the connection.
- On the press of Connect Slack (user decision), and never unasked: one release of Slack's own command-line tool, named in the code with its size and hash (`utils/slack-cli-release.ts`), from `github.com/slackapi/slack-cli`. It runs only when its sha256 is the published one: no script, nothing outside `<userData>/slack-cli`, removed after the setup.
- That tool's own calls to Slack, under the sign-in the user confirms in Slack, with telemetry and self-update off. Geniro itself never calls the methods only the tool may use.
- On the press of Open Slack under Join my company, Delete it or Try now (user decision): Slack's page with Allow in the user's own browser, for the company app the user's line names, with the return on the daemon's loopback `/v1/slack/oauth/callback`. With the key it gives, Geniro makes, installs, cuts off and deletes that user's own bot and no other app, and gives the key back (`slack-setup.md` → _A company's app_). Without a press only what is still held is let go: the cut-off and the key.
- Held open while Slack is set up and Geniro runs, unlike every other item here: that is what a message can arrive on.
- Read: the bot's own name and workspace, the channels it was added to, direct messages to it, and every message of those channels: Slack has no narrower event for a reply without a mention. One that is not the owner's, or stands outside a thread the bot works in, is dropped unread; the other messages of such a thread are asked for (`conversations.replies`) only when the owner writes there, and go to the agent alone.
- What leaves the Mac is what the agent says there: its answer, its questions, and the command or call it asks leave for, with registered secrets masked.
- What arrives starts an agent on this Mac, so only the owner's messages and presses count (`triggers-slack.md` → _Who is heard_).
- `GENIRO_SLACK_API_URL` works on a stand alone, for a loopback address. A stand never fetches the tool: it runs the one `GENIRO_SLACK_CLI` names, or has none.

## 13. The user's own machine, over the user's own SSH

Mechanics: `main-machines.md`, `machine-chats.md`.

- Only machines the user added in Settings → Machines, through the `ssh` command, which never asks a question (`BatchMode`). A connection forwards no agent, screen, ticket or port of its own accord. No port but the server's sshd is ever opened for it, and a port of its loopback is reached only when the user or an agent opens it in that chat's browser.
- Two ways in, never mixed:
  - **A line of `geniro connect`.** It holds the server's address, its host key and a key that works once, for 15 minutes, and only for `geniro accept`. The host key is checked before anything is sent. The Mac hands in a key of Geniro's own, one per server, and goes in by it from then on: `-F /dev/null`, only that key, only that host key. The server holds it to the ports of its own loopback, where Geniro and the sites its agents run answer, and lets it open none (`restrict,pty,port-forwarding,permitopen,permitlisten`; sshd takes no "none" in `permitlisten`, so it names one port nobody may take). It keeps a shell on purpose (user decision): the Mac restarts and updates the server by it. So taking the key back shuts out no session already open and nobody who left another way in, and every place that offers it says so.
  - **An address the user typed.** Their own `ssh`, keys and configuration, of which Geniro reads, writes and keeps nothing.
- For a line alone Geniro reads two things of the user's ssh: `ssh -G` and the lists of known hosts it names, to find under which address the Mac has met that host key. Nothing is written there.
- `geniro connect` tries the whole way in on the server itself first, and prints no line where sshd refuses. Of `authorized_keys` it writes its own lines alone.
- The server updates itself, as its Mac asks for the Mac's own version (user request): the published installer and archive of that release, checked against its checksum, fetched by the server alone. Its root service `geniro-update` takes a version from the user Geniro runs as and nothing else, judges again that it is a newer release (`scripts/server/update.sh`), and never goes back to an older one. Whoever disabled it stays without it.
- With no machine added nothing is run or checked.
- The Geniro at the other end is asked who it is before anything else. When it is not the one the user added, no session is asked for, no window opens and an open one closes.
- Every connection of its window is recognised the same way before a byte goes there, and none is made while the tunnel is down.
- What is sent there is what the user started there, and no more (user decision; `machine-chats.md`): a chat's messages with their files, the saved agent or team it runs with, its project's instructions, and the code of the folder it was started in (user decision), its `.env` files only for a project the user said so for. Never an account folder or a file a CLI keeps its sign-in in. The machine clones what it can from the repository itself.
- What keeps it in step with this Mac sends (user decisions; `machine-sync.md`): memory and knowledge of the Mac and of the projects with a chat there, the user's own rules, skills and allowed settings of their CLIs, and Geniro's MCP servers with their keys, all at once. Never a refresh token, an access key, a paired device or a share key.
- What an agent there asks of this Mac for a chat this Mac has there (user request; `machine-chats.md` → _What its agent asks of this Mac_): the board, the saved chats, the other threads, the saved agents without their accounts, and that chat's own browser jar. Over the connection the Mac holds, never a port of the Mac, and only while it is open. Never a folder, a command, a secret or a browser jar of another chat.
- What setting it up sends (user decision; `machine-chats.md` → _Setting a machine up_): the sign-ins that stand in the user's list there, the name and email of their git, the time zone and the language. They go through the tunnel in a body, never in an address, an argument or a log. The page of a sign-in made on the machine is opened in the browser of this Mac, and what the browser brings back to this Mac's loopback goes to the CLI there.

## LAN gateway

The one inbound exception, with its public tunnel: `lan-gateway.md`.
