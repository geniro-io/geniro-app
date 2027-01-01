---
description: Local-first network constraints — the thirteen kinds of outbound call geniro allows, the LAN gateway and the public tunnel, each with its limits
paths:
  - "apps/ui/src/main/**"
  - "apps/ui/src/renderer/index.html"
  - "apps/ui/src/renderer/chats/use-show-in-finder*"
  - "apps/ui/src/renderer/chats/browser/chat-link*"
  - "apps/ui/src/renderer/chats/artifact-frame*"
  - "apps/ui/src/renderer/chats/plugin-page-frame*"
  - "apps/daemon/src/auth/**"
  - "apps/daemon/src/v1/**/remote-*"
  - "apps/daemon/src/v1/shares/**"
  - "apps/daemon/src/v1/plugins/**"
  - "apps/daemon/src/v1/browser/**"
  - "apps/daemon/src/v1/slack/**"
  - "apps/daemon/src/v1/code-accounts/**"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/**"
  - "apps/daemon/src/v1/agents/adapters/**/*machine-login*"
  - "apps/daemon/src/v1/machine-setup/**"
  - "apps/daemon/src/v1/agents/services/polled-spend*"
  - "apps/daemon/src/v1/agents/utils/polled-spend*"
  - "apps/daemon/src/v1/agents/services/pull-request-lifecycle*"
  - "apps/daemon/src/v1/agents/utils/pull-request-lifecycle*"
  - "apps/daemon/src/v1/agents/services/model-price-catalog*"
  - "apps/daemon/src/v1/agents/utils/model-prices*"
  - "apps/daemon/src/v1/agents/utils/artifact-page*"
  - "apps/daemon/src/v1/agents/services/artifact-store*"
  - "apps/daemon/src/v1/agents/controllers/artifacts.controller*"
  - "apps/daemon/src/v1/agents/utils/host-gallery*"
  - "apps/daemon/src/v1/agents/utils/host-ui*"
  - "apps/daemon/src/v1/agents/services/gallery-image*"
  - "apps/daemon/src/v1/agents/services/surface-media*"
  - "apps/daemon/src/v1/agents/services/run-download-budget*"
  - "apps/daemon/src/v1/agents/utils/remote-image*"
  - "apps/daemon/src/v1/mcp/tools/show-artifact/**"
  - "apps/daemon/src/v1/mcp/tools/show-gallery/**"
  - "apps/daemon/src/v1/mcp/tools/show-ui/**"
  - "apps/daemon/src/v1/mcp/tools/browser-*/**"
  - "apps/daemon/src/v1/task-trackers/**"
  - "apps/daemon/src/v1/mcp-registry/services/mcp-tracker-reads*"
  - "scripts/fetch-search-model.mjs"
  - ".github/workflows/model-assets.yaml"
---

# Network constraints (local-first & security)

No geniro backend, telemetry, account or sync. geniro never holds a credential of its own, never syncs user data anywhere, and never talks to a machine on someone else's say-so. Exactly thirteen kinds of outbound call are allowed; a fourteenth is a user decision. Other rules cite these numbers.

## 1. The user's own login, the user's own data

- Pull requests: the user's `gh` (GitHub) and `glab` (GitLab, gitlab.com or self-hosted) CLIs. geniro holds no token but the ones made for the user's own servers (below), and reads no CLI config. `glab` is asked only about hosts its own `glab auth status` reports signed in; a host without a login is never queried. A missing CLI, login or access is explained beside the row with the command that fixes it, run in Terminal only on the user's press; a GitHub sign-in is the one below instead, since `gh auth login` in Terminal would make that account the active one.
  - The logins themselves (`v1/code-accounts`): `gh auth status` and `glab auth status` list them while setup's code step, Settings → Integrations, a project's page or **Run task** is open, and again on return to the window. A sign-in by a one-time code runs only on the user's press, on the Mac or a paired device, inside the app and never in Terminal; it gives `gh` back the account that was active, unless GitHub is known to refuse it. Signing out is the Mac's alone (user decision 2026-12-25), and so is an access token typed for a GitLab server that gives no code: it is handed to `glab` once, on stdin, and never kept, logged or echoed, not even by a refusal of its own request. `glab` drops the login it has before it checks a token, so one is taken only for a server `glab` holds no working login for. Only the repository's host and its `owner/name` at GitHub leave main (`project-code.ts`), never the remote's address, which can hold a password, and to a paired device only for a folder some thread works in (`isThreadFolder`, _LAN gateway_). Whether each GitHub account may push there is asked (`gh api repos/…`) while a project's account menu or **Run task** is open, at most once in 5 minutes for one account and repository, and once in 30 seconds while GitHub does not answer.
  - For the user's own servers, and only once one is in Settings → Machines (user decisions 2027-01-01; `v1/machine-setup/adapters/`). Neither ever copies, renews or ends the login `gh` or `glab` of this Mac works by, a personal token that lasts for good included (user decision 2027-01-01):
    - GitHub: one sign-in of its own for all servers, by a one-time code on the user's press, made by `gh auth login --no-expiring --scopes workflow` in a folder and without the Keychain, so that the login of the Mac is out of its reach. There is no other way for a server to get one from this Mac. A token short-lived or of another account than the one in Settings is revoked at once.
    - GitLab: geniro creates a token in the user's own account with no press, through `glab api` of this Mac: `POST user/personal_access_tokens`, one for each server and GitLab, `Geniro server <id>`, for at most 360 days, with the granular rights of `GRANULAR_SCOPES` alone (code, merge requests, work items, pipelines of the user's projects; never tokens, keys, members or settings). At most one a day for a server and host by itself, a new one 30 days before the end; one GitLab refused is replaced on a press alone. It is revoked by its number (`DELETE personal_access_tokens/<id>`) when its server is removed, whether or not that answers, and once the server answers that it holds another or none; until GitLab confirms, that is tried again every 5 minutes and Settings → Machines names it. Where GitLab makes none (before 19.2, or forbidden), the server is signed in to by a code of that GitLab on the user's press. That sign-in is the server's own, as is one its owner makes there by hand: geniro keeps no record of it and never ends it, since a session renews itself and no later token is proof that it is the same one. Nowhere is the user told to end the whole app **GitHub CLI** or **GitLab CLI**, which would sign this Mac out too. On a server, as a chat's project is first cloned there from an SSH address, each GitLab its `glab` is signed in to is asked once for that project (`GET projects/<path>`, `gitlab-web-address.ts`).
  - A project's own GitHub account, or the one chosen in Settings, is used by every process Geniro starts for that project and by every read and merge of a pull request its threads opened (`daemon-run-processes.md` → _GitHub account_). It is named to `gh`, never its token.
  - The review screen reads files and patches of pull requests no folder has checked out only while it is open.
  - States for team notes (`main/pull-request-state-watcher.ts`): only pull requests named by a thread whose notes were read within the last hour, each at most every 5 minutes, never again once merged, kept in memory only.
  - Followed pull requests (`pull-request-follow-reader.ts`): only those a thread of this profile opened under the user's own login, while open, at most 30 a minute over all hosts, through the user's own `gh` and `glab`; a GitLab server only while `glab` is signed in to it. One by another author is read once and then dropped. How many review threads are open is read, never their text. A GitHub branch's rules and protection are read only for the merge dialog.
  - Two writes, each only from the user's press in the merge dialog, on the Mac or a paired device, and only on the commit that dialog showed (`pull-request-merge.ts`): `gh pr merge --match-head-commit` on GitHub, and `glab api --method PUT …/merge_requests/<iid>/merge` with that commit as `sha` on GitLab, on the server the merge request lives on. `--admin` only on GitHub, from its separate Merge without review; GitLab gets no way past an approval rule. But for the tokens of servers above, `glab api` is otherwise never called with a method that writes. Never auto-merge, a merge train, a comment, an approval, a rule change, a push or a branch delete.
  - An analysis (`PullRequestLifecycleService`) reads only pull requests its analysed runs named, only while an analysis reads them or files a team card. In memory only (merged or closed for the daemon's life, open for 10 minutes). What cannot be read answers with a reason, never as zero.
- The user's own `git`, against the `origin` of a repository they work in, under the login git itself uses there (credential helper, SSH key). geniro reads and keeps none of it.
  - Pull, in the branch picker: `git pull --ff-only`, only on the user's press (`git-info.ts`).
  - A new copy for a card or a schedule run (`worktree-base.ts`; user decision 2026-12-29, the autopilot, the manager's starts and schedules included, so with nobody pressing): one `git fetch` of the default branch alone, only when the folder is on a main branch with no commit of its own, at most one a minute per repository and account, given up after 15 s, never asking for a password. It writes `origin/<branch>` and nothing else, and never pushes.
  - The folder of a chat another Geniro of the user's starts here (item 13): the same `git fetch`, of the one branch the chat starts from, each time, and the start is refused when it fails.
- The sign-in to Codex for the user's own servers (user decision 2026-12-29; `agents/adapters/codex/codex-machine-login.ts`): OpenAI's `auth.openai.com` and one `GET /v1/models` of `api.openai.com`, as its guide for apps on a user's own machines describes. The Mac asks only when a server of the user's is to be signed in; a server only to renew or end the session it holds. Every address is held to the vendor's origin, no redirect is followed, and no answer of theirs is logged.
- cursor's account spend (`polled-spend.service.ts`) and plan limits (`CursorAcpAdapter.readPlanLimits`): one fixed host, each account under its own login (a named configuration's `auth.json`, else the `cursor-access-token` Keychain item). The token is used for that request only and never stored; a failure is "no cost reported" / "no reading".
  - Spend: at most every 60 s while a cursor run produces items, every 10 min otherwise, never when idle, at most `CURSOR_USAGE_MAX_PAGES` pages per account per poll.
  - Limits: only when a readout opens or a turn's reading is taken, at most once per account every `CURSOR_PLAN_LIMITS_MIN_INTERVAL_MS`.

## 2. geniro's own public release metadata and artifacts

- Anonymous, from the project's own GitHub releases (`api.github.com`, `github.com`): `main/updater.ts`, `main/update-installer.ts`.
- `scripts/install.sh`, run by the user: the Mac app, or on their Linux server its archive, refused when it differs from `SHA256SUMS.txt`.
- The search model (`main/search-model/`): only the files the pinned manifest names, from its own pre-release tag of the same repository, only when the user turns search by meaning on or presses Update model, each checked against `SHA256SUMS.txt` and the manifest's sha256 before use.
- The speech model (`main/speech-model/`): the same, from its own manifest and tag, only when the user presses Download, or Update when a newer Geniro pins another model. A download the app was quit under goes on at the next launch.
- Hugging Face is reached only by the `model-assets` workflow (which never replaces a published file) and the dev-only `scripts/fetch-search-model.mjs`, never by the app.

## 3. An artifact page loading public libraries

- cdnjs, jsDelivr `/npm/` (not `/gh/`), unpkg and Google Fonts only (`ARTIFACT_PAGE_CSP`). `ARTIFACT_CDN_HOSTS` in `main/network-lockdown.ts` is its twin: the default session's loopback proxy (item 11) always admits those exact hosts. Chromium itself resolves loopback alone. Never add `cdn.tailwindcss.com`; pages use the v4 browser build from jsDelivr.
- Scripts, stylesheets and fonts only. `connect-src` stays shut and `img-src` is `data:` only. Only the framed page gets `'self'` in `media-src` (`ARTIFACT_SERVED_PAGE_CSP`), for its own media on the key-gated route; a share envelope and a saved file keep `media-src data:`.
- The route sends `Referrer-Policy: no-referrer`, because the page URL carries its key.
- The frame's sandbox is `allow-scripts` alone; main cancels any frame navigation off the artifact route. A link the user clicked opens in their browser without confirmation (user decision). Its address can carry the page's data out, so the page's own script must never be able to ask for one: the address comes only on the port `ARTIFACT_LINK_SCRIPT` hands the host before anything of the page runs, one per click the browser marks as the user's, and the host (`use-frame-links.ts`) believes the first port of a frame's window alone. Never take a link from a plain message, and never let anything run ahead of that script; a click on the page's own inlined picture opens the image viewer.
- A `data-geniro-open` button shows a path in Finder only on the user's fresh click inside the frame (`navigator.userActivation`), one per click, never from a paired device. A plain folder opens; anything else (a file, a folder with an extension or holding `Contents`, judged on the real path) is only revealed, so nothing is launched.
- A markdown link to a local absolute path opens by file type or by the agent's `open:` / `reveal:` prefix (user decision 2026-12-17; `chats/file-link.ts`): text and pictures in the app's viewer, read through the daemon; anything else in Finder through the same gates. A `file:` URL or a relative path does not open. Open in editor runs `/usr/bin/open -t` (`denyRemotely`): the default text editor, never the file's own app.
- Answers a page saves reach the daemon through its host, never from the page itself (when the host acts: `ui-chats-cards.md` → _Artifacts_).

## 4. The public model price catalog

- `ModelPriceCatalog` GETs the constant `MODEL_PRICE_CATALOG_URL` with no credential or user data, at most one refresh an hour (user decision), retried on `MODEL_PRICES_RETRY_AFTER_MS`, never blocking boot; failures are logged and swallowed. Last good copy: `<userData>/model-prices.json`.
- An unlisted model has no price ("not measured", never $0). Tests set `fetchModelPrices: false`.

## 5. A CLI vendor's installer, on the user's press or on a server they added

- `curl -fsSL <url> | <shell>` with the one constant script URL of the CLI's descriptor (`main/agents/<cli>.ts` → `installer`). On a Mac never unasked. A machine the user added runs it for the CLIs this Mac has and it lacks (user decision 2026-12-29); updating them stays the user's press.
- There too `claude plugin` installs the plugins the user has on this Mac, from the marketplaces it names (user decision 2026-12-29). It takes a public address or one that git reaches by a key, never one with a sign-in in it.
- On a server without a `glab` that fits, and only when this Mac is signed in to a GitLab (user decision 2027-01-01): the one release named in the code with its size and hash (`code-accounts/utils/glab-release.ts`) from `gitlab.com/gitlab-org/cli`, into `~/.local/bin` of its user, never as root. It runs only when its sha256 is the published one; a new version is a change of that file.
- `brew install` and `brew upgrade` of `gh` and `glab`, those two names alone (`CodeToolsService`; user decision 2026-12-30), on the press of a button that names the tool, on the Mac or a paired device. Homebrew itself is never installed: without it the button opens the tool's own page.

## 6. An encrypted artifact page, through the user's own CLI

Mechanics: `shares.md`.

- Only the AES-256-GCM envelope leaves the Mac; the key travels in the link's `#fragment` (and, for an agent's own share, in that agent's transcript: `storage-split.md`). Never upload plaintext.
- The destination is one the user added in Settings → Sharing: `gcloud`, `aws` or their own program as argv, never a shell. geniro holds no credential and runs no host.
- Only on a press, or by an agent's `show_artifact(share: true)` while "Let agents share pages" is on (off by default). The one retry is after the user's own sign-in press (`shares.md` → _Signed out_). A revoke runs unattended only while `Settings.sharing.autoRevokeAfterDays` is set (off by default).
- A paired device may list shares, share a page, read a link and revoke links one at a time, for any run, only to places the Mac already holds (user decision 2026-12-18). Everything else is desktop only (`DesktopOnlyGuard`): the config (a paired device may not write `Settings.sharing`), a place's check, a destination's sign-in, revoke-all. Accepted by decision: while agents may share, a message from a paired device can still ask an agent to share.

## 7. A gallery picture or a card's media an agent named by URL

- The daemon downloads it once, at the tool call (`utils/remote-image.ts`); the row names the stored copy. The renderer never fetches: a markdown image by URL is still refused, and its CSP adds only `media-src 'self' blob:`.
- Public hosts only: every resolved address of every hop is judged at connect time (`guardedLookup`); loopback, private, link-local and reserved ranges are refused, an IP literal is judged directly.
- http(s) only, no credentials in the URL, at most 3 redirects, 15 s per picture and 45 s per call, `MAX_REMOTE_IMAGE_BYTES` per picture, `MAX_UI_MEDIA_BYTES` per video or sound, `MAX_RUN_DOWNLOAD_BYTES` per run (`RunDownloadBudget`); types judged by bytes. No credential or user data is added.
- The URL is the agent's, so outside `auto` a call naming one is put to the user (`hostGalleryDownloads`, `hostUiDownloads`); a local-only gallery stays auto-approved.

## 8. The in-app browser

- Any address, for the user and for agents (user decision), only on the user's own press or link click or an agent's tool call. Words in the address bar that are not an address go to the fixed `https://duckduckgo.com/?q=`.
- Tabs are `WebContentsView`s owned by main (`main/browser/`), never an iframe or `<webview>` in the renderer. Their sessions reach the network only through the loopback egress proxy (`egress-proxy.ts`); `session.defaultSession` has a proxy of its own, which admits only the library hosts (item 3) and the sites of approved plugins (item 11); never give one session the other's. The browser of a chat on a machine has a proxy of its own: `localhost` there is the machine's, over the tunnel of item 13, and of the rest only the public internet is open (user decision: the safe default): this Mac's own addresses and its home network, public addresses under the prefixes of its interfaces included, are refused at the connection, by the address a name resolved to (`reachesHomeNetwork`). No port of the Mac is opened for it.
- Outside `auto`, the first open of each new host in a chat raises a card. An agent-caused navigation to an unapproved host is cancelled, and an agent may not read or drive a tab on a host neither approved nor opened by the user in that chat. The user's own navigation never asks. A host the user typed, or opened from a transcript link, is approved for that chat in main only, never one reached by a link inside a page or a redirect; the daemon still asks before an agent's own first open of it.
- Agents drive tabs only through `webContents.debugger` inside main: no remote-debugging port, no second Chromium. The daemon reaches the window through one registered socket, never a room. Every browser IPC channel is `denyRemotely`.
- Page permissions are denied; downloads go to `~/Downloads`; a certificate error is passed only by the user's "Continue anyway", never by an agent.

## 9. A plugin command the user approved

Mechanics: `plugins.md`.

- Run on this Mac through `/bin/sh -c` in the open thread's folder, or, for a project, in its own folder, under the user's own login. When a plugin on screen (tab, strip) runs its command by itself: `plugins.md` → _Renderer_. A button runs on a press or, without a screen, on the schedule the user approved with the plugin (user decision 2026-12-27; none by default). geniro holds no credential for it and keeps its output in memory only, but for what the button itself saves and the message it writes (`plugins.md` → _What a plugin keeps_).
- Only the exact text the user approved runs, and a command's output never becomes a command: `plugins.md` → _Approval_, _Buttons_.
- 30 s default timeout (120 s at most), 1 MB of output, one run per plugin and folder at a time, a timed one at most once a minute.
- Only a registered secret is masked in the output (`redactSecrets`); an unregistered one can show in the block.
- The command that checks a goal is held to the same (user decision 2026-12-25): this Mac, the thread's folder, the user's login, only the exact text allowed, by the user or by the turn's own rules, and never on a timer (`daemon-host-tools-outcomes.md` → _Checks_).

## 10. An MCP server the user added to Geniro

Mechanics: `mcp-registry.md`.

- At whatever address the user gave, loopback and private included (user decision). Reached only for an agent's call in a turn or the user's press (Check, the check a Move, a Copy key or a new key starts, and a read of an issue tracker, below), never on a timer. Two exceptions: an agent step of an approved plugin, on its press or its approved schedule, calls the read-only tools it names (user decision 2026-12-27; `plugins.md` → _A check_), and (user decision 2026-12-22) a remote server whose last connection got no answer is tried again by itself a few times (the schedule and what ends it: `mcp-registry.md` → _The gateway_).
- **An issue tracker** the user connected (Linear, Jira; user decision 2026-12-30): the daemon itself calls that server's issue-reading tools, only on the user's press of Take tasks (its source switch, search, Load tasks and Add included; never a change of its project) or Refresh, on the Mac or a paired device. One press reads at most 50 issues with their descriptions and the fields the window shows (it shows each issue before it is taken, user decision 2026-12-31; nothing of it is stored before Add) under one deadline, in as many calls as the tracker's pages and sites need; Linear sends the texts apart, and that part ends after 15 s with the list shown without them. A failed read is never tried again by itself. Never on a timer, at boot, on opening a board or a card, on a card's start or by the autopilot. Only the tools `ISSUE_TRACKERS` names, none the server marks as writing (`McpTrackerReadsService`, the one way in); before each call the server's file must still be the one the press began with and still on for the card's project. It writes nothing there: an issue's status and pull request link are the agent's, in its own turn. Mechanics: `daemon-projects-tasks.md` → _Linked cards_.
- Only a server whose file equals its approved copy connects.
- Its own Keychain values go only to its own URL, never across a redirect to another origin (`redirectPolicy: 'same-origin'`). A command server runs from its approved command in the thread's folder (`McpServerProcesses`); a global `npx` one is found by npm in Geniro's own folder, never in the thread's (`mcp-registry.md`).
- `McpOAuthService.askSignInOffer`: one GET of the server's protected-resource metadata, no redirect, only after a 401 on a Check, a turn's call or a tracker read, and on the Sign in press.
- OAuth sign-in only on the user's Sign in press, Connect of an issue tracker included (renewal when a call, a Check or a tracker read needs it): the server's metadata (RFC 9728), then only the authorization server it names (RFC 8414: registration, token, revocation). The page opens in the user's own browser; the return is the daemon's loopback `/v1/mcp/oauth/callback`, never a geniro host. Redirects, and what a token and a client are bound to: `mcp-registry.md` → _Sign-in_.
- Geniro's client metadata document (`site/oauth/client-metadata.json`, published by `pages.yaml`) is a static file; the daemon GETs it at most once per Sign in press, anonymously, without a redirect, only when the authorization server takes the document (it is tried before dynamic registration).

## 11. A plugin's page, to the sites the user approved

User decision 2026-12-26. Mechanics: `plugins.md`.

- Only the hosts the plugin's approved `plugin.yaml` names under `sites`, only while that plugin is approved and on. Every other page of a plugin, a preview included, is served with no site at all. A change of the list is a change of the plugin: its command and buttons stop until the user approves it, and the card and Review name every site the approved copy lacks.
- Never a bare `*`, a path, or a loopback address, by name or by what the name resolves to. `https` and `wss` unless the entry says `http://`.
- Two locks. The page's own policy (`connect-src`, `img-src`, `media-src`, `font-src`; `frame-src` stays shut). On the Mac also the loopback proxy of `session.defaultSession`: main asks the daemon about each new connection and, every 10 s, about the open ones; no answer is a refusal, a refused name is never resolved, and tunnels to a site no longer admitted are cut. Never `<-loopback>` on that session. No restart: the list never goes into `host-resolver-rules`.
- The proxy refuses a `CONNECT` without a `User-Agent`. That is WebRTC's, which no CSP directive stops; without the rule an unapproved preview reaches every admitted host. Measured under Electron 45.8.2; measure again at every Electron upgrade.
- Data only, never code: the page's scripts run by the hash of the approved text, so a script fetched from a site does not run (`script-src` never gets `'unsafe-inline'`, `'unsafe-eval'` or a host).
- The frame is `credentialless`: no saved cookie of the user's goes to a site, and no referrer. A site that asks for a client certificate gets none.
- A link the user clicks in an approved page opens any address, as in a published page (item 3), and its address can carry the page's data. In a preview links and buttons are dead.
- On a paired device the page's policy is the only lock, and the device goes to the site itself. WebRTC and, in Safari, an early connection can reach an address not on the list; only the plugin's own data could leave that way. An unapproved page is therefore never drawn there: the device gets a picture made on the Mac.

## 12. The user's own Slack app

User decision 2026-12-29. Mechanics: `triggers-slack.md`.

- `slack.com` and the socket address its `apps.connections.open` answers with, under the two tokens of the app, and only once the user pasted them or pressed Connect Slack. No Geniro app, client secret, server or public address: Slack never calls the Mac, the Mac holds the connection.
- On the press of Connect Slack (user decision 2026-12-30), and never unasked: one release of Slack's own command-line tool, named in the code with its size and hash (`utils/slack-cli-release.ts`), from `github.com/slackapi/slack-cli`. It runs only when its sha256 is the published one, and is not the installer of item 5: no script, nothing outside `<userData>/slack-cli`, removed after the setup. A new version is a change of that file.
- That tool's own calls to Slack, under the sign-in the user confirms in Slack: it makes and installs the one app, with telemetry and self-update off, and its sign-in is taken back before the app's tokens are used (`triggers-slack.md` → _The setup_). Geniro itself never calls the methods only the tool may use.
- On the press of Open Slack under Join my company, Delete it or Try now (user decision 2026-12-30): Slack's page with Allow in the user's own browser, for the company app the user's line names, with the return on the daemon's loopback `/v1/slack/oauth/callback`. With the key it gives, Geniro makes, installs, cuts off and deletes that user's own bot and no other app (`apps.manifest.create`, `apps.managedInstall`, `apps.connectManager`, `apps.disconnectManager`, `apps.manifest.delete`), and gives the key back (`triggers-slack.md` → _A company's app_). Without a press only what is still held is let go, at a launch and a few minutes apart: the cut-off and the key. The bot that waited for its cut-off is connected then, installed once more first where Geniro was restarted meanwhile.
- Held open while Slack is set up and Geniro runs, unlike every other item here: that is what a message can arrive on.
- Read: the bot's own name and workspace, the channels it was added to, direct messages to it, and every message of those channels: Slack has no narrower event for a reply without a mention. One that is not the owner's, or stands outside a thread the bot works in, is dropped unread; the other messages of such a thread are asked for (`conversations.replies`) only when the owner writes there, and go to the agent alone. Written, in the thread the owner wrote in: answers, the list of steps, the sign of work and reactions on the owner's messages.
- What leaves the Mac is what the agent says there: its answer, its questions, and the command or call it asks leave for, with registered secrets masked. An unregistered one can show.
- What arrives starts an agent on this Mac, so only the owner's messages and presses count (`triggers-slack.md` → _Who is heard_).
- `GENIRO_SLACK_API_URL` works on a stand alone, for a loopback address. A stand never fetches the tool: it runs the one `GENIRO_SLACK_CLI` names, or has none.

## 13. The user's own machine, over the user's own SSH

User decisions 2026-12-28 and 2026-12-29. Mechanics: `apps/ui/src/main/AGENTS.md` → _Machines_, `machine-chats.md`.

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
- What is sent there is what the user started there, and no more (user decision; `machine-chats.md`): a chat's messages with their files, the saved agent or team it runs with, its project's instructions, and the code of the folder it was started in (user decision 2026-12-29), its `.env` files only for a project the user said so for. Never an account folder or a file a CLI keeps its sign-in in. The machine clones what it can from the repository itself.
- What keeps it in step with this Mac sends (user decisions 2026-12-29; `machine-sync.md`): memory and knowledge of the Mac and of the projects with a chat there, the user's own rules, skills and allowed settings of their CLIs, and Geniro's MCP servers with their keys, all at once. Never a refresh token, an access key, a paired device or a share key.
- What an agent there asks of this Mac for a chat this Mac has there (user request 2026-12-30; `machine-chats.md` → _What its agent asks of this Mac_): the board, the saved chats, the other threads, the saved agents without their accounts, and that chat's own browser jar. Over the connection the Mac holds, never a port of the Mac, and only while it is open. Never a folder, a command, a secret or a browser jar of another chat.
- What setting it up sends (user decision 2026-12-29; `machine-chats.md` → _Setting a machine up_): the sign-ins that stand in the user's list there, the name and email of their git, the time zone and the language. They go through the tunnel in a body, never in an address, an argument or a log. The page of a sign-in made on the machine is opened in the browser of this Mac, and what the browser brings back to this Mac's loopback goes to the CLI there.

## LAN gateway

`main/remote/`, `Settings.remoteAccessEnabled`: the one inbound exception, off by default on a new install (only a settings migration writes it on, into a file older than the key). Mechanics: `apps/ui/src/main/AGENTS.md` → _LAN gateway_.

- The daemon still binds `127.0.0.1` only; every LAN-facing byte goes through that directory, which reverse-proxies to loopback.
- Nothing reaches the daemon for an unpaired device: pairing gates `/v1/*`, `/health` and the `/ws` upgrade. Each of them, and the gateway's own routes, also checks `Origin` against the request's `Host`.
- One exception (user decision): a GET or HEAD of exactly an artifact page's media (`isArtifactMediaRequest`) passes without the cookie and WITHOUT the launch token, gated by the page's own 256-bit key at the daemon, because the opaque-origin frame sends no `SameSite` cookie. A GET of exactly a plugin page (`/v1/plugin-pages/:id`) passes the same way, gated by its own 256-bit key: a `credentialless` frame sends no cookie at all. It answers the page's HTML, which holds no data.
- The daemon token never leaves the machine: the gateway injects `Authorization`, strips what the browser sent and rewrites the token in a `/ws` upgrade URL. Reading the daemon handle is `denyRemotely`; the status read has the token blanked.
- Pairing takes one of two proofs that the person stands at the Mac. The 6-digit code shown there: rate-limited per address and globally, the global limit rotates it. Or the key in the Mac's QR code (user decision 2026-12-30): 128 bits, spent by its first use and replaced together with the code, so it lives 10 minutes at most. A wrong key counts as no attempt.
- The key stands only in the QR code's picture, after the `#` a browser never sends. The address on screen and what Copy takes never hold it; the page removes it from the address bar before anything reads it; no log, error or answer names it; a paired device is sent neither it nor the code. An address found on the internet therefore still needs the code.
- A sign-in works only on the address it was made on. On a public one, only while exactly that address is open: the tunnel's mask admits a page of the provider's zone, never a sign-in on it. Closing a link pauses its sign-ins and does not end them: the same address opened again knows the phone (user decision 2026-12-30), and only removing the device ends them. `RemoteGateway.signedIn` is the one check, for the page's session, `/v1`, `/ws`, the bridge and the events alike. A sign-in older than this rule is bound to the first home address it is used on.
- A device that just paired may say it is one of up to three listed ones of its kind, once and within 5 minutes; that sign-in alone then moves to that row. A question left open hides no row: the same phone may come by the next link before it answers. A browser cannot be recognised across links by itself: every tunnel name is a site of its own (Public Suffix List). Never offer or join a device with more rights than a code gives.
- A `Host` geniro would not hand out is refused (only loopback, private IPv4, link-local/unique-local IPv6, `*.local`).
- **Geniro without a window** (a Linux server, `apps/ui/src/server/`) listens on `127.0.0.1` alone, never on the network; the way in is SSH, or a proxy the user runs. Its `Host` list is loopback and the exact names in `GENIRO_SERVER_PROXY_HOSTS`, never a mask.
  - Its pairing code is given to its owner alone: `geniro pair` prints it over SSH, through a socket only the service's own user may open, and an owner's window shows it. A paired device gets no code and cannot revoke an owner's session. `geniro pair --json` makes an owner's device instead of a code: who can sign in as that user already holds everything it guards. Its session is tied to the key sshd let that Mac in by (`server/connect/authorized-keys.ts` tells the command, the Mac does not), or to the machine's id for the user's own SSH, so taking the Mac out ends it.
  - An owner's session is let through where a paired device is refused for being one, never where the request is malformed. It exists on a server only; the Mac's gateway makes none.
- Git reads of a folder a paired device names (user decision 2026-12-30): changes, their texts and commits only of the thread's own folders, named with the thread (`ThreadChangesReader.holds`); the branch, the start commit and where the code lives (`readProjectCode`), asked before a thread is named, only of a folder some thread works in (`isThreadFolder`), and of that folder's own branch alone (`gitInfoForRemote`): the repository's other branches and the paths of its other working copies stay on the Mac. Never take a setting, a project or a card for proof that a folder is Geniro's: a paired device writes them. The names of a folder's settings files and the answer about them (`getMachineFiles`, `allowMachineFiles`) are behind the same check. A chat on a server counts by the folder of the Mac it was started from, never by its path there. A server's owner is not limited. Every other channel that takes a folder is `denyRemotely` or `denyGuests`. It keeps a folder nobody opened in Geniro from being read; it is no control against the paired device, which may start a thread in any folder.
- Local files on a paired device (user decision 2026-12-17, `LocalFileService`): the viewer's routes may read a file a chat or card link names. One outside the run's or card's folders, a hard link, or one whose name says it holds a secret (`utils/sensitive-path.ts`) answers a question and a one-time token; only a read carrying that token reads it, for that scope and that very file (device and inode), within ten minutes. This guards the user from an unasked secret, on the Mac too; it is no control against the paired device.
  - Geniro's own data folder is refused outright (`utils/geniro-own-data.ts`): `daemon.json`, settings, database, logs and plugins never leave the Mac. Files it keeps for chats and cards, `worktrees/`, `practice/` and a work folder the thread runs in are read like any other file.
  - Judged as written, on the real path and by the folder it opens (device and inode): macOS opens one folder under names the real path keeps apart. Text only, at most 2 MB (or the first 256 KB on request), never binary. Pictures open through the image routes with no question (user decision); one that route refuses is never read as text.
- A paired device may refresh plugins, press their buttons, approve, edit, re-folder and delete them (user decisions), so it can make an approved command run on the Mac. It draws an approved plugin's page itself and reaches that page's sites itself (item 11); an unapproved one it gets as a picture. Only Show file in Finder stays on the Mac.

## Programs with an access key

User decision 2026-12-28. `main/remote/api-gate.ts`, the daemon's `v1/external-api/`.

- A key opens `/api/v1` and nothing else: seven actions on chats, never the daemon's other routes, `/ws` or the gateway's own. A missing, unknown and revoked key get one 401. The right `read` starts and answers nothing.
- On a Mac it is a loopback listener of its own (`local-api.ts`), there only while a key exists. The LAN gateway and the tunnel answer 404 on `/api`. On a server the gateway, itself on loopback, answers it.
- `GET /health/check` answers there too, without a key: whether the daemon is ready, and nothing else.
- `Host` and `Origin` are checked as on the gateway. The daemon gets the key's id, name and right in `x-geniro-key`, never the key; whatever a client sent under that name is dropped, and no answer carries the daemon's token.
- A program names a saved agent or a CLI and a project, never a folder, a permission mode or a team. It may answer a question without a secret field and allow a CLI's own shell command once. Every other card is the user's, the CLI's own ask to read or change a file included: where a card is put up it names its origin, and a new kind is closed until that is decided (`ANSWER_IN_GENIRO`).
- Revoking a key ends every stream it holds. Keys are made on the Mac or by a server's owner; a paired device lists and revokes them.
- The `geniro` command and `packages/client` reach only the address the user logged in to: `https`, or `http` on loopback, never through a redirect. `--ssh` is the user's own `ssh`, for as long as the command runs (item 13's limits).

## Public tunnel

`main/remote/tunnel.ts`: a third-party client the user already has (`cloudflared` first, `ngrok` beside it when needed), pointed at the gateway's loopback side. geniro hosts nothing and holds no credential for it.

- Tunnel requests meet the same Host guard, pairing gate (above: a sign-in is bound to its address), `Origin` check and injected credential.
- The Host widening is a `*.suffix` mask that exists only while the tunnel is open, and the exact printed host only while it is checked. Never admit a bare `*` or a one-label suffix, and match only at a label boundary (`evilngrok-free.app` is not under `*.ngrok-free.app`).
- The readiness check runs while starting only, in main's Node, reaching only the user's own tunnel and its zone's nameservers, with no credential. Never ask the system resolver for the new name: an early lookup can leave the address dead on the user's network. Once per start the nameservers are first asked for a name outside every zone: where a resolver on the way answers it (port 53 intercepted), the new name is never asked and this Mac cannot check.
- The address is shown with a warning (`unchecked`) only once several checks in a row (`TUNNEL_UNCHECKED_MIN_RESULTS`) could not be run on this Mac and about 30 s have passed since the address came (user decision), whatever the cause: port 53 intercepted, the zone's nameservers out of reach, or no connection to the address. A check that ran and found no answer yet starts both counts again, so a short outage never shows an address known to be unpublished.
- A connected client whose name its provider has not published yet is kept for up to `TUNNEL_PUBLISH_WAIT_MS`, never restarted: a new tunnel gets a new name and starts that wait over. The page says who is slow and for how long.
- `ngrok` is started when `cloudflared` is not installed, fails, or has no address that answers `TUNNEL_BACKUP_AFTER_MS` after the press, printed or not; the first to answer through the public route is kept and the other is stopped at once (user decision). A printed address alone never wins, and a failed check of one provider says nothing about the other: `ngrok` is tried then too, and an address is shown `unchecked` only when this Mac can check no client's address that is still running. It runs on the user's own ngrok account, shows visitors ngrok's warning page and can put the public IP in the link: the page says so wherever an ngrok link is shown.
- Opened only by a press at the Mac (`denyRemotely`). A launch starts with no tunnel; turning remote access off closes it.
- A paired device that turns remote access off is answered first; the tunnel and the listener close after it (`main/remote/after-answer.ts`), so the device shows off only on the Mac's word.
- Never: a relay or rendezvous host of geniro's own, a credential for one, a tunnel opened unasked, or reaching the daemon other than through loopback.
