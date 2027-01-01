---
description: Local-first network constraints — the twelve kinds of outbound call geniro allows, each with its limits; the gateway's rule is lan-gateway.md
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
  - "apps/daemon/src/v1/slack/**/slack-api*"
  - "apps/daemon/src/v1/slack/**/slack-cli*"
  - "apps/daemon/src/v1/slack/**/slack-socket*"
  - "apps/daemon/src/v1/code-accounts/**"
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
---
# Network constraints (local-first & security)

No geniro backend, telemetry, account or sync. geniro never holds a credential of its own, never syncs user data anywhere, and never talks to a machine on someone else's say-so. Exactly twelve kinds of outbound call are allowed; a thirteenth is a user decision. Other rules cite these numbers.

## 1. The user's own login, the user's own data

- Pull requests: the user's `gh` (GitHub) and `glab` (GitLab, gitlab.com or self-hosted) CLIs. geniro holds no token and reads no CLI config. `glab` is asked only about hosts its own `glab auth status` reports signed in; a host without a login is never queried. A missing CLI, login or access is explained beside the row with the command that fixes it, run in Terminal only on the user's press; a GitHub sign-in is the one below instead, since `gh auth login` in Terminal would make that account the active one.
  - The logins themselves (`v1/code-accounts`): `gh auth status` and `glab auth status` list them while setup's code step, Settings → Integrations, a project's page or **Run task** is open, and again on return to the window. A sign-in by a one-time code runs only on the user's press, on the Mac or a paired device, inside the app and never in Terminal; it gives `gh` back the account that was active, unless GitHub is known to refuse it. Signing out is the Mac's alone (user decision), and so is an access token typed for a GitLab server that gives no code: it is handed to `glab` once, on stdin, and never kept, logged or echoed, not even by a refusal of its own request. `glab` drops the login it has before it checks a token, so one is taken only for a server `glab` holds no working login for. Only the repository's host and its `owner/name` at GitHub leave main (`project-code.ts`), never the remote's address, which can hold a password, and to a paired device only for a folder some thread works in (`isThreadFolder`, _LAN gateway_). Whether each GitHub account may push there is asked (`gh api repos/…`) while a project's account menu or **Run task** is open, at most once in 5 minutes for one account and repository, and once in 30 seconds while GitHub does not answer.
  - A project's own GitHub account, or the one chosen in Settings, is used by every process Geniro starts for that project and by every read and merge of a pull request its threads opened (`daemon-github-account.md`). It is named to `gh`, never its token.
  - The review screen reads files and patches of pull requests no folder has checked out only while it is open.
  - States for team notes (`main/pull-request-state-watcher.ts`): only pull requests named by a thread whose notes were read within the last hour, each at most every 5 minutes, never again once merged, kept in memory only.
  - Followed pull requests (`pull-request-follow-reader.ts`): only those a thread of this profile opened under the user's own login, while open, at most 30 a minute over all hosts, through the user's own `gh` and `glab`; a GitLab server only while `glab` is signed in to it. One by another author is read once and then dropped. How many review threads are open is read, never their text. A GitHub branch's rules and protection are read only for the merge dialog.
  - Two writes, each only from the user's press in the merge dialog, on the Mac or a paired device, and only on the commit that dialog showed (`pull-request-merge.ts`): `gh pr merge --match-head-commit` on GitHub, and `glab api --method PUT …/merge_requests/<iid>/merge` with that commit as `sha` on GitLab, on the server the merge request lives on. `--admin` only on GitHub, from its separate Merge without review; GitLab gets no way past an approval rule. `glab api` is otherwise never called with a method that writes. Never auto-merge, a merge train, a comment, an approval, a rule change, a push or a branch delete.
  - An analysis (`PullRequestLifecycleService`) reads only pull requests its analysed runs named, only while an analysis reads them or files a team card. In memory only (merged or closed for the daemon's life, open for 10 minutes). What cannot be read answers with a reason, never as zero.
- The user's own `git`, against the `origin` of a repository they work in, under the login git itself uses there (credential helper, SSH key). geniro reads and keeps none of it.
  - Pull, in the branch picker: `git pull --ff-only`, only on the user's press (`git-info.ts`).
  - A new copy for a card or a schedule run (`worktree-base.ts`; user decision, the autopilot, the manager's starts and schedules included, so with nobody pressing): one `git fetch` of the default branch alone, only when the folder is on a main branch with no commit of its own, at most one a minute per repository and account, given up after 15 s, never asking for a password. It writes `origin/<branch>` and nothing else, and never pushes.
- cursor's account spend (`polled-spend.service.ts`) and plan limits (`CursorAcpAdapter.readPlanLimits`): one fixed host, each account under its own login (a named configuration's `auth.json`, else the `cursor-access-token` Keychain item). The token is used for that request only and never stored; a failure is "no cost reported" / "no reading".
  - Spend: at most every 60 s while a cursor run produces items, every 10 min otherwise, never when idle, at most `CURSOR_USAGE_MAX_PAGES` pages per account per poll.
  - Limits: only when a readout opens or a turn's reading is taken, at most once per account every `CURSOR_PLAN_LIMITS_MIN_INTERVAL_MS`.

## 2. geniro's own public release metadata and artifacts

- Anonymous, from the project's own GitHub releases (`api.github.com`, `github.com`): `main/updater.ts`, `main/update-installer.ts`.
- The search model (`main/search-model/`): only the files the pinned manifest names, from its own pre-release tag of the same repository, only when the user turns search by meaning on or presses Update model, each checked against `SHA256SUMS.txt` and the manifest's sha256 before use.
- The speech model (`main/speech-model/`): the same, from its own manifest and tag, only when the user presses Download, or Update when a newer Geniro pins another model. A download the app was quit under goes on at the next launch.
- Hugging Face is reached only by the `model-assets` workflow (which never replaces a published file) and the dev-only `scripts/fetch-search-model.mjs`, never by the app.

## 3. An artifact page loading public libraries

- cdnjs, jsDelivr `/npm/` (not `/gh/`), unpkg and Google Fonts only (`ARTIFACT_PAGE_CSP`). `ARTIFACT_CDN_HOSTS` in `main/network-lockdown.ts` is its twin: the default session's loopback proxy (item 11) always admits those exact hosts. Chromium itself resolves loopback alone. Never add `cdn.tailwindcss.com`; pages use the v4 browser build from jsDelivr.
- Scripts, stylesheets and fonts only. `connect-src` stays shut and `img-src` is `data:` only. Only the framed page gets `'self'` in `media-src` (`ARTIFACT_SERVED_PAGE_CSP`), for its own media on the key-gated route; a share envelope and a saved file keep `media-src data:`.
- The route sends `Referrer-Policy: no-referrer`, because the page URL carries its key.
- The frame's sandbox is `allow-scripts` alone; main cancels any frame navigation off the artifact route. A link the user clicked opens in their browser without confirmation (user decision). Its address can carry the page's data out, so the page's own script must never be able to ask for one: the address comes only on the port `ARTIFACT_LINK_SCRIPT` hands the host before anything of the page runs, one per click the browser marks as the user's, and the host (`use-frame-links.ts`) believes the first port of a frame's window alone. Never take a link from a plain message, and never let anything run ahead of that script; a click on the page's own inlined picture opens the image viewer.
- A `data-geniro-open` button shows a path in Finder only on the user's fresh click inside the frame (`navigator.userActivation`), one per click, never from a paired device. A plain folder opens; anything else (a file, a folder with an extension or holding `Contents`, judged on the real path) is only revealed, so nothing is launched.
- A markdown link to a local absolute path opens by file type or by the agent's `open:` / `reveal:` prefix (user decision; `chats/file-link.ts`): text and pictures in the app's viewer, read through the daemon; anything else in Finder through the same gates. A `file:` URL or a relative path does not open. Open in editor runs `/usr/bin/open -t` (`denyRemotely`): the default text editor, never the file's own app.
- Answers a page saves reach the daemon through its host, never from the page itself (when the host acts: `ui-artifacts.md`).

## 4. The public model price catalog

- `ModelPriceCatalog` GETs the constant `MODEL_PRICE_CATALOG_URL` with no credential or user data, at most one refresh an hour (user decision), retried on `MODEL_PRICES_RETRY_AFTER_MS`, never blocking boot; failures are logged and swallowed. Last good copy: `<userData>/model-prices.json`.
- An unlisted model has no price ("not measured", never $0). Tests set `fetchModelPrices: false`.

## 5. A CLI vendor's installer, on the user's press

- `curl -fsSL <url> | <shell>` with the one constant script URL of the CLI's descriptor (`main/agents/<cli>.ts` → `installer`). Never unasked.
- `brew install` and `brew upgrade` of `gh` and `glab`, those two names alone (`CodeToolsService`; user decision), on the press of a button that names the tool, on the Mac or a paired device. Homebrew itself is never installed: without it the button opens the tool's own page.

## 6. An encrypted artifact page, through the user's own CLI

Mechanics: `shares.md`.

- Only the AES-256-GCM envelope leaves the Mac; the key travels in the link's `#fragment` (and, for an agent's own share, in that agent's transcript: `storage-split.md`). Never upload plaintext.
- The destination is one the user added in Settings → Sharing: `gcloud`, `aws` or their own program as argv, never a shell. geniro holds no credential and runs no host.
- Only on a press, or by an agent's `show_artifact(share: true)` while "Let agents share pages" is on (off by default). The one retry is after the user's own sign-in press (`shares.md` → _Signed out_). A revoke runs unattended only while `Settings.sharing.autoRevokeAfterDays` is set (off by default).
- A paired device may list shares, share a page, read a link and revoke links one at a time, for any run, only to places the Mac already holds (user decision). Everything else is desktop only (`DesktopOnlyGuard`): the config (a paired device may not write `Settings.sharing`), a place's check, a destination's sign-in, revoke-all. Accepted by decision: while agents may share, a message from a paired device can still ask an agent to share.

## 7. A gallery picture or a card's media an agent named by URL

- The daemon downloads it once, at the tool call (`utils/remote-image.ts`); the row names the stored copy. The renderer never fetches: a markdown image by URL is still refused, and its CSP adds only `media-src 'self' blob:`.
- Public hosts only: every resolved address of every hop is judged at connect time (`guardedLookup`); loopback, private, link-local and reserved ranges are refused, an IP literal is judged directly.
- http(s) only, no credentials in the URL, at most 3 redirects, 15 s per picture and 45 s per call, `MAX_REMOTE_IMAGE_BYTES` per picture, `MAX_UI_MEDIA_BYTES` per video or sound, `MAX_RUN_DOWNLOAD_BYTES` per run (`RunDownloadBudget`); types judged by bytes. No credential or user data is added.
- The URL is the agent's, so outside `auto` a call naming one is put to the user (`hostGalleryDownloads`, `hostUiDownloads`); a local-only gallery stays auto-approved.

## 8. The in-app browser

- Any address, for the user and for agents (user decision), only on the user's own press or link click or an agent's tool call. Words in the address bar that are not an address go to the fixed `https://duckduckgo.com/?q=`.
- Tabs are `WebContentsView`s owned by main (`main/browser/`), never an iframe or `<webview>` in the renderer. Their sessions reach the network only through the loopback egress proxy (`egress-proxy.ts`); `session.defaultSession` has a proxy of its own, which admits only the library hosts (item 3) and the sites of approved plugins (item 11); never give one session the other's.
- Outside `auto`, the first open of each new host in a chat raises a card. An agent-caused navigation to an unapproved host is cancelled, and an agent may not read or drive a tab on a host neither approved nor opened by the user in that chat. The user's own navigation never asks. A host the user typed, or opened from a transcript link, is approved for that chat in main only, never one reached by a link inside a page or a redirect; the daemon still asks before an agent's own first open of it.
- Agents drive tabs only through `webContents.debugger` inside main: no remote-debugging port, no second Chromium. The daemon reaches the window through one registered socket, never a room. Every browser IPC channel is `denyRemotely`.
- Page permissions are denied; downloads go to `~/Downloads`; a certificate error is passed only by the user's "Continue anyway", never by an agent.

## 9. A plugin command the user approved

Mechanics: `plugins.md`.

- Run on this Mac through `/bin/sh -c` in the open thread's folder, or, for a project, in its own folder, under the user's own login. When a plugin on screen (tab, strip) runs its command by itself: `ui-plugins.md`. A button runs on a press or, without a screen, on the schedule the user approved with the plugin (user decision; none by default). geniro holds no credential for it and keeps its output in memory only, but for what the button itself saves and the message it writes (`plugins-checks.md` → _What a plugin keeps_).
- Only the exact text the user approved runs, and a command's output never becomes a command: `plugins.md` → _Approval_, _Buttons_.
- 30 s default timeout (120 s at most), 1 MB of output, one run per plugin and folder at a time, a timed one at most once a minute.
- Only a registered secret is masked in the output (`redactSecrets`); an unregistered one can show in the block.
- The command that checks a goal is held to the same (user decision): this Mac, the thread's folder, the user's login, only the exact text allowed, by the user or by the turn's own rules, and never on a timer (`daemon-host-tools-outcomes.md` → _Checks_).

## 10. An MCP server the user added to Geniro

Mechanics: `mcp-registry.md`.

- At whatever address the user gave, loopback and private included (user decision). Reached only for an agent's call in a turn or the user's press (Check, the check a Move, a Copy key or a new key starts, and a read of an issue tracker, below), never on a timer. Two exceptions: an agent step of an approved plugin, on its press or its approved schedule, calls the read-only tools it names (user decision; `plugins-checks.md`), and (user decision) a remote server whose last connection got no answer is tried again by itself a few times (`mcp-registry.md` → _The gateway_).
- **An issue tracker** the user connected (Linear, Jira; user decision): the daemon itself calls that server's issue-reading tools, only on the user's press of Take tasks (its source switch, search, Load tasks and Add included; never a change of its project) or Refresh, on the Mac or a paired device. One press reads at most 50 issues with their descriptions and the fields the window shows (it shows each issue before it is taken, user decision; nothing of it is stored before Add) under one deadline, in as many calls as the tracker's pages and sites need; Linear sends the texts apart, and that part ends after 15 s with the list shown without them. A failed read is never tried again by itself. Never on a timer, at boot, on opening a board or a card, on a card's start or by the autopilot. Only the tools `ISSUE_TRACKERS` names, none the server marks as writing (`McpTrackerReadsService`, the one way in); before each call the server's file must still be the one the press began with and still on for the card's project. It writes nothing there: an issue's status and pull request link are the agent's, in its own turn. Mechanics: `daemon-task-trackers.md`.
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
- On the press of Connect Slack (user decision), and never unasked: one release of Slack's own command-line tool, named in the code with its size and hash (`utils/slack-cli-release.ts`), from `github.com/slackapi/slack-cli`. It runs only when its sha256 is the published one, and is not the installer of item 5: no script, nothing outside `<userData>/slack-cli`, removed after the setup. A new version is a change of that file.
- That tool's own calls to Slack, under the sign-in the user confirms in Slack: it makes and installs the one app, with telemetry and self-update off, and its sign-in is taken back before the app's tokens are used (`slack-setup.md` → _The setup_). Geniro itself never calls the methods only the tool may use.
- On the press of Open Slack under Join my company, Delete it or Try now (user decision): Slack's page with Allow in the user's own browser, for the company app the user's line names, with the return on the daemon's loopback `/v1/slack/oauth/callback`. With the key it gives, Geniro makes, installs, cuts off and deletes that user's own bot and no other app (`apps.manifest.create`, `apps.managedInstall`, `apps.connectManager`, `apps.disconnectManager`, `apps.manifest.delete`), and gives the key back (`slack-setup.md` → _A company's app_). Without a press only what is still held is let go, at a launch and a few minutes apart: the cut-off and the key. The bot that waited for its cut-off is connected then, installed once more first where Geniro was restarted meanwhile.
- Held open while Slack is set up and Geniro runs, unlike every other item here: that is what a message can arrive on.
- Read: the bot's own name and workspace, the channels it was added to, direct messages to it, and every message of those channels: Slack has no narrower event for a reply without a mention. One that is not the owner's, or stands outside a thread the bot works in, is dropped unread; the other messages of such a thread are asked for (`conversations.replies`) only when the owner writes there, and go to the agent alone. Written, in the thread the owner wrote in: answers, the list of steps, the sign of work and reactions on the owner's messages.
- What leaves the Mac is what the agent says there: its answer, its questions, and the command or call it asks leave for, with registered secrets masked. An unregistered one can show.
- What arrives starts an agent on this Mac, so only the owner's messages and presses count (`triggers-slack.md` → _Who is heard_).
- `GENIRO_SLACK_API_URL` works on a stand alone, for a loopback address. A stand never fetches the tool: it runs the one `GENIRO_SLACK_CLI` names, or has none.

## LAN gateway

The one inbound exception, with its public tunnel: `lan-gateway.md`.
