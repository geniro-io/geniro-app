---
description: Local-first network constraints — the ten kinds of outbound call geniro allows, the LAN gateway and the public tunnel, each with its limits
paths:
  - "apps/ui/src/main/**"
  - "apps/ui/src/renderer/index.html"
  - "apps/ui/src/renderer/chats/use-show-in-finder*"
  - "apps/ui/src/renderer/chats/browser/chat-link*"
  - "apps/ui/src/renderer/chats/artifact-frame*"
  - "apps/daemon/src/auth/**"
  - "apps/daemon/src/v1/**/remote-*"
  - "apps/daemon/src/v1/shares/**"
  - "apps/daemon/src/v1/plugins/**"
  - "apps/daemon/src/v1/browser/**"
  - "apps/daemon/src/v1/agents/adapters/cursor-acp/**"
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
  - "scripts/fetch-search-model.mjs"
  - ".github/workflows/model-assets.yaml"
---
# Network constraints (local-first & security)

No geniro backend, telemetry, account or sync. geniro never holds a credential of its own, never syncs user data anywhere, and never talks to a machine on someone else's say-so. Exactly ten kinds of outbound call are allowed; an eleventh is a user decision. Other rules cite these numbers.

## 1. The user's own login, the user's own data

- Pull requests: the user's `gh` (GitHub) and `glab` (GitLab, gitlab.com or self-hosted) CLIs. geniro holds no token and reads no CLI config. `glab` is asked only about hosts its own `glab auth status` reports signed in; a host without a login is never queried. A missing CLI, login or access is explained beside the row with the command that fixes it, run in Terminal only on the user's press.
  - The review screen reads files and patches of pull requests no folder has checked out only while it is open.
  - States for team notes (`main/pull-request-state-watcher.ts`): only pull requests named by a thread whose notes were read within the last hour, each at most every 5 minutes, never again once merged, kept in memory only.
  - An analysis (`PullRequestLifecycleService`) reads only pull requests its analysed runs named, only while an analysis reads them or files a team card. In memory only (merged or closed for the daemon's life, open for 10 minutes). What cannot be read answers with a reason, never as zero.
- cursor's account spend (`polled-spend.service.ts`) and plan limits (`CursorAcpAdapter.readPlanLimits`): one fixed host, each account under its own login (a named configuration's `auth.json`, else the `cursor-access-token` Keychain item). The token is used for that request only and never stored; a failure is "no cost reported" / "no reading".
  - Spend: at most every 60 s while a cursor run produces items, every 10 min otherwise, never when idle, at most `CURSOR_USAGE_MAX_PAGES` pages per account per poll.
  - Limits: only when a readout opens or a turn's reading is taken, at most once per account every `CURSOR_PLAN_LIMITS_MIN_INTERVAL_MS`.

## 2. geniro's own public release metadata and artifacts

- Anonymous, from the project's own GitHub releases (`api.github.com`, `github.com`): `main/updater.ts`, `main/update-installer.ts`.
- The search model (`main/search-model/`): only the files the pinned manifest names, from its own pre-release tag of the same repository, only when the user turns search by meaning on or presses Update model, each checked against `SHA256SUMS.txt` and the manifest's sha256 before use.
- Hugging Face is reached only by the `model-assets` workflow (which never replaces a published file) and the dev-only `scripts/fetch-search-model.mjs`, never by the app.

## 3. An artifact page loading public libraries

- cdnjs, jsDelivr `/npm/` (not `/gh/`), unpkg and Google Fonts only (`ARTIFACT_PAGE_CSP`). `ARTIFACT_CDN_HOSTS` in `main/network-lockdown.ts` is its twin: Chromium resolves those exact hosts and nothing else. Never add `cdn.tailwindcss.com`; pages use the v4 browser build from jsDelivr.
- Scripts, stylesheets and fonts only. `connect-src` stays shut and `img-src` is `data:` only. Only the framed page gets `'self'` in `media-src` (`ARTIFACT_SERVED_PAGE_CSP`), for its own media on the key-gated route; a share envelope and a saved file keep `media-src data:`.
- The route sends `Referrer-Policy: no-referrer`, because the page URL carries its key.
- The frame's sandbox is `allow-scripts` alone; main cancels any frame navigation off the artifact route. A posted link opens in the user's browser without confirmation (user decision); a click on the page's own inlined picture opens the image viewer.
- A `data-geniro-open` button shows a path in Finder only on the user's fresh click inside the frame (`navigator.userActivation`), one per click, never from a paired device. A plain folder opens; anything else (a file, a folder with an extension or holding `Contents`, judged on the real path) is only revealed, so nothing is launched.
- A markdown link to a local absolute path opens by file type or by the agent's `open:` / `reveal:` prefix (user decision 2026-12-17; `chats/file-link.ts`): text and pictures in the app's viewer, read through the daemon; anything else in Finder through the same gates. A `file:` URL or a relative path does not open. Open in editor runs `/usr/bin/open -t` (`denyRemotely`): the default text editor, never the file's own app.
- Answers a page saves reach the daemon through its host, never from the page itself, and only while the frame holds focus.

## 4. The public model price catalog

- `ModelPriceCatalog` GETs the constant `MODEL_PRICE_CATALOG_URL` with no credential or user data, at most one refresh an hour (user decision), retried on `MODEL_PRICES_RETRY_AFTER_MS`, never blocking boot; failures are logged and swallowed. Last good copy: `<userData>/model-prices.json`.
- An unlisted model has no price ("not measured", never $0). Tests set `fetchModelPrices: false`.

## 5. A CLI vendor's installer, on the user's press

- `curl -fsSL <url> | <shell>` with the one constant script URL of the CLI's descriptor (`main/agents/<cli>.ts` → `installer`). Never unasked.

## 6. An encrypted artifact page, through the user's own CLI

Mechanics: `shares.md`.

- Only the AES-256-GCM envelope leaves the Mac; the key travels in the link's `#fragment` (and, for an agent's own share, in that agent's transcript: `storage-split.md`). Never upload plaintext.
- The destination is one the user added in Settings → Sharing: `gcloud`, `aws` or their own program as argv, never a shell. geniro holds no credential and runs no host.
- Only on a press, or by an agent's `show_artifact(share: true)` while "Let agents share pages" is on (off by default). A share that failed because the CLI is signed out is retried once after the user's own sign-in press; nothing else retries. A revoke runs unattended only while `Settings.sharing.autoRevokeAfterDays` is set (off by default).
- A paired device may list shares, share a page, read a link and revoke links one at a time, for any run, only to places the Mac already holds (user decision 2026-12-18). Everything else is desktop only (`DesktopOnlyGuard`): the config (a paired device may not write `Settings.sharing`), a place's check, a destination's sign-in, revoke-all. Accepted by decision: while agents may share, a message from a paired device can still ask an agent to share.

## 7. A gallery picture or a card's media an agent named by URL

- The daemon downloads it once, at the tool call (`utils/remote-image.ts`); the row names the stored copy. The renderer never fetches: a markdown image by URL is still refused, and its CSP adds only `media-src 'self' blob:`.
- Public hosts only: every resolved address of every hop is judged at connect time (`guardedLookup`); loopback, private, link-local and reserved ranges are refused, an IP literal is judged directly.
- http(s) only, no credentials in the URL, at most 3 redirects, 15 s per picture and 45 s per call, `MAX_REMOTE_IMAGE_BYTES` per picture, `MAX_UI_MEDIA_BYTES` per video or sound, `MAX_RUN_DOWNLOAD_BYTES` per run (`RunDownloadBudget`); types judged by bytes. No credential or user data is added.
- The URL is the agent's, so outside `auto` a call naming one is put to the user (`hostGalleryDownloads`, `hostUiDownloads`); a local-only gallery stays auto-approved.

## 8. The in-app browser

- Any address, for the user and for agents (user decision), only on the user's own press or link click or an agent's tool call. Words in the address bar that are not an address go to the fixed `https://duckduckgo.com/?q=`.
- Tabs are `WebContentsView`s owned by main (`main/browser/`), never an iframe or `<webview>` in the renderer. Their sessions reach the network only through the loopback egress proxy (`egress-proxy.ts`); the process-wide lockdown stays, so the main window, the renderer and artifact pages still reach no remote host, and `session.defaultSession` keeps its black hole.
- Outside `auto`, the first open of each new host in a chat raises a card. An agent-caused navigation to an unapproved host is cancelled, and an agent may not read or drive a tab on a host neither approved nor opened by the user in that chat. The user's own navigation never asks and approves the host for that chat in main only; the daemon still asks before an agent's own first open of it.
- Agents drive tabs only through `webContents.debugger` inside main: no remote-debugging port, no second Chromium. The daemon reaches the window through one registered socket, never a room. Every browser IPC channel is `denyRemotely`.
- Page permissions are denied; downloads go to `~/Downloads`; a certificate error is passed only by the user's "Continue anyway", never by an agent.

## 9. A plugin command the user approved

Mechanics: `plugins.md`.

- Run on this Mac through `/bin/sh -c` in the open thread's folder, under the user's own login, only while the thread's side panel holding its block is open, or on a button press. geniro holds no credential for it and keeps its output in memory only.
- The exact text is approved: a file that differs from its approved copy, or was never approved, runs nothing. Commands and buttons come only from the approved file, never from command output; data reaches a button only as `PLUGIN_*` env values read from the daemon's own cached result.
- 30 s default timeout (120 s at most), 1 MB of output, one run per plugin and folder at a time; the timer refreshes at most once a minute.
- Only a registered secret is masked in the output (`redactSecrets`); an unregistered one can show in the block.

## 10. An MCP server the user added to Geniro

Mechanics: `mcp-registry.md`.

- At whatever address the user gave, loopback and private included (user decision). Reached only for an agent's call in a turn or the user's press (Check, and the check a Move, a Copy key or a new key starts), never on a timer. One exception (user decision 2026-12-22): a remote server whose last connection got no answer is tried again by itself at most five times, with growing pauses over about nine minutes and only while its last outcome stays no answer (`utils/silent-server-retries.ts`).
- Only a server whose file equals its approved copy connects.
- Its own Keychain values go only to its own URL, never across a redirect to another origin (`redirectPolicy: 'same-origin'`). A command server runs from its approved command in the thread's folder (`McpServerProcesses`).
- `McpOAuthService.askSignInOffer`: one GET of the server's protected-resource metadata, no redirect, only after a 401 on a Check or a turn's call, and on the Sign in press.
- OAuth sign-in only on the user's Sign in press (renewal when a call or Check needs it): the server's metadata (RFC 9728), then only the authorization server it names (RFC 8414: registration, token, revocation). The page opens in the user's own browser; the return is the daemon's loopback `/v1/mcp/oauth/callback`, never a geniro host. A request carrying a code, a token or a client secret never follows a redirect. A token is bound to, and sent only to, the server URL it was issued for.
- Geniro's client metadata document (`site/oauth/client-metadata.json`, published by `pages.yaml`) is a static file; the daemon GETs it at most once per Sign in press, anonymously, without a redirect, only when the server offers no dynamic registration.

## LAN gateway

`main/remote/`, `Settings.remoteAccessEnabled`: the one inbound exception. Mechanics: `apps/ui/src/main/AGENTS.md` → _LAN gateway_.

- The daemon still binds `127.0.0.1` only; every LAN-facing byte goes through that directory, which reverse-proxies to loopback.
- Nothing reaches the daemon for an unpaired device: pairing gates `/v1/*`, `/health` and the `/ws` upgrade. Each of them, and the gateway's own routes, also checks `Origin` against the request's `Host`.
- One exception (user decision): a GET or HEAD of exactly an artifact page's media (`isArtifactMediaRequest`) passes without the cookie and WITHOUT the launch token, gated by the page's own 256-bit key at the daemon, because the opaque-origin frame sends no `SameSite` cookie.
- The daemon token never leaves the machine: the gateway injects `Authorization`, strips what the browser sent and rewrites the token in a `/ws` upgrade URL. Reading the daemon handle is `denyRemotely`; the status read has the token blanked.
- Pairing is a 6-digit code shown on the Mac, rate-limited per address and globally; the global limit rotates the code.
- A `Host` geniro would not hand out is refused (only loopback, private IPv4, link-local/unique-local IPv6, `*.local`).
- Local files on a paired device (user decision 2026-12-17, `LocalFileService`): the viewer's routes may read a file a chat or card link names. One outside the run's or card's folders, a hard link, or one whose name says it holds a secret (`utils/sensitive-path.ts`) answers a question and a one-time token; only a read carrying that token reads it, for that scope and that very file (device and inode), within ten minutes. This guards the user from an unasked secret; it is no control against the paired device.
  - Geniro's own data folder is refused outright (`utils/geniro-own-data.ts`): `daemon.json`, settings, database, logs and plugins never leave the Mac. Files it keeps for chats and cards, `worktrees/`, `practice/` and a work folder the thread runs in are read like any other file.
  - Judged as written and on the real path. Text only, at most 2 MB (or the first 256 KB on request), never binary. Pictures open through the image routes with no question (user decision); one that route refuses is never read as text.
- A paired device may refresh plugins, press their buttons, approve, edit, re-folder and delete them (user decisions), so it can make an approved command run on the Mac. Only Show file in Finder stays on the Mac.

## Public tunnel

`main/remote/tunnel.ts`: a third-party client the user already has (`cloudflared`, else `ngrok`), pointed at the gateway's loopback side. geniro hosts nothing and holds no credential for it.

- Tunnel requests meet the same Host guard, pairing gate, `Origin` check and injected credential.
- The Host widening is a `*.suffix` mask that exists only while the tunnel is open, and the exact printed host only while it is checked. Never admit a bare `*` or a one-label suffix.
- The readiness check runs while starting only, in main's Node, reaching only the user's own tunnel and its zone's nameservers, with no credential. Never ask the system resolver for the new name: an early lookup can leave the address dead on the user's network. When this Mac cannot check, the address is shown with a warning after about 30 s (user decision).
- Opened only by a press at the Mac (`denyRemotely`). A launch starts with no tunnel; turning remote access off closes it.
- Never: a relay or rendezvous host of geniro's own, a credential for one, a tunnel opened unasked, or reaching the daemon other than through loopback.
