---
name: run-desktop
description: Run and drive the Geniro desktop UI on headless Linux (a cloud sandbox), where Electron cannot launch. Use when asked to start or screenshot the app, or to interact with its UI, in such a container. Drives the real renderer bundle in Chromium against a real daemon. On a Mac use `pnpm dev` or a stand (scripts/stand/README.md) instead.
---

The driver `.claude/skills/run-desktop/driver.mjs` opens the renderer bundle in the sandbox's Chromium, wired to a real daemon, with `window.geniro` stubbed. The daemon runs under Electron's Node where the binary is installed, else under host Node; the Electron download is a 403 in such a sandbox: report it, don't route around it. What it shows is not "verified" in the sense of `AGENTS.md` (_Before finishing any work_).

## Prerequisites (once per container)

```bash
pnpm install && pnpm build        # the daemon's dist/ and the renderer's out/
pnpm rebuild:native               # only where node_modules/electron/dist holds Electron
mkdir -p ~/.geniro-run-pw && npm i --prefix ~/.geniro-run-pw playwright-core
```

Never run `npm install` inside this pnpm workspace: it prunes hoisted packages and breaks the daemon. The driver finds Chromium under `/opt/pw-browsers` and `claude` on `PATH`; `GENIRO_PW=<dir>` names another playwright-core.

## Run

```bash
tmux new-session -d -s georun -x 220 -y 50
tmux send-keys -t georun 'node .claude/skills/run-desktop/driver.mjs' Enter
timeout 20 bash -c 'until tmux capture-pane -t georun -p | grep -q "driver>"; do sleep 0.3; done'
tmux send-keys -t georun 'launch' Enter
timeout 70 bash -c 'until tmux capture-pane -t georun -p | grep -qE "app shell ready|WARN"; do sleep 0.5; done'
tmux send-keys -t georun 'ss chats' Enter          # /tmp/shots/chats.png, or under SCREENSHOT_DIR
tmux capture-pane -t georun -p                       # read command output
```

Then open the picture. A blank frame means the launch failed.

### Commands

| command | what it does |
|---|---|
| `launch` | boot daemon + warm probe + Chromium + stub, open the renderer |
| `caps` | print `GET /v1/capabilities` (the claude modes probe verdict) |
| `nav <Chats\|Tasks\|Scheduled\|Projects\|Agents\|Teams\|Settings>` | click a row of the main menu. Matches VISIBLE text: a page of a folded section, or of the 64px rail (a window under 1200px), returns `NOT_FOUND` |
| `seed-team` | drop a demo team (an acceptEdits + an auto agent) — run AFTER `launch`, then `nav Teams` |
| `fill <css-sel> <text>` | fill an input/textarea |
| `click <css-sel>` / `click-text <text>` | click (DOM click; coords not needed) |
| `send` | click the composer's Send button |
| `approve` / `deny` | answer a pending approval card |
| `mdrag <from-sel> -> <to-sel>` | pointer drag from one element's centre to another's, in 12 steps — for React Flow edges, whose handles are not clickable and take no HTML5 drag |
| `ss [name]` | screenshot → `/tmp/shots/<name>.png` |
| `ss-el <name> <css-sel>` | screenshot of the first matching ELEMENT only → `/tmp/shots/<name>.png` (`ss-el: NOT_FOUND` if nothing matches) |
| `text [css-sel]` | print innerText |
| `options <css-sel>` | print an open menu's `[role="option"]` rows within the matched element (label, `aria-selected`, `disabled`) |
| `js <expr>` | run an expression in the page (Playwright `page.evaluate`) |
| `help` | list every command name |
| `quit` | close browser, kill daemon, exit |

Set before the driver starts:

- `GENIRO_RUN_PHONE=1`: a phone's touch viewport. `GENIRO_HEADED=1`: a visible window.
- `GENIRO_RUN_SETTINGS=<json file>`: extra `settings.json` keys the stub answers with; a write from the app wins over them.
- `GENIRO_RUN_PRS=<json file>`: the thread's pull requests by URL, from real `gh pr view --json` output.
- `GENIRO_RUN_GIT=dirty`: the stubbed git answers with two branches and an unclean tree.
- `GENIRO_FAKE_UPDATE=<version>[:<phase>[:<progress>]]`: an app update, e.g. `1.47.0:downloading:0.62`.
- `GENIRO_RUN_CONFIG_DIR=<path>`: another agent configuration for every chat, when the default account is at its limit. `GENIRO_RUN_CWD`: the chats' folder, a throwaway by default.

Useful selectors: composer `textarea[aria-label="Task for the new run"]`, approval chip `[aria-label="Tool-approval mode"]`, Send `button[aria-label="Send"]`. A dropdown is `role="option"` buttons behind `[data-menu-trigger]`: click the trigger, then `ss` or `options <sel>`.

## When it fails

- `daemon exited code=1`, `Cannot find module` or a `dlopen` error of better-sqlite3: `pnpm install --force && pnpm build`, then `pnpm rebuild:native` where Electron is installed.
- `playwright-core not found`: the last line of Prerequisites.
- `WARN: app shell not detected`: the renderer isn't built, or the daemon didn't come up (`caps`, the launch log).

## Never

- Copy its browser flags (`--no-sandbox`, `--disable-web-security`, `bypassCSP`) into app code or CI, or load a remote origin in this browser: it reaches the daemon and its token.
- Drop `BROWSER_KEYCHAIN_FLAGS`: without them a Chrome on a Mac asks the user for their Keychain. The paired phone is `scripts/stand/phone.mjs`.
