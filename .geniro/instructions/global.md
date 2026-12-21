# Custom Instructions

Project-specific rules and steps that apply to Geniro pipeline + discovery skills
(implement, plan, review, refactor, debug, onboard, investigate). Skills read this
file at the start of each run and at every phase-boundary refresh via
`${CLAUDE_PLUGIN_ROOT}/skills/_shared/load-custom-instructions.md`.

## Rules

- Run `pnpm full-check` before marking any task complete (see AGENTS.md →
  *Before finishing any work*). Never invoke `vitest` directly; use the
  package.json scripts (`pnpm test:unit`, or `pnpm --filter <pkg> test:unit`).
- Renderer design system: `.claude/rules/renderer-design-system.md` and `.claude/rules/renderer-components.md`.
- **Browser automation is `agent-browser` — the CLI, not a built-in tool.** Every
  browser-driven step of testing and development goes through it: driving the
  renderer, reproducing a UI bug, taking a verification screenshot, opening a
  tracker/issue page to read its attachments, or any web page at all. Load its
  usage guide first (`agent-browser skills get core`; `... get electron` for the
  Electron shell, `... get dogfood` for exploratory QA) — the CLI serves the docs
  for the installed version. Prefer it over playwright-mcp /
  `mcp__plugin_playwright_playwright__*` and over any other built-in web tool;
  those stay unused unless agent-browser genuinely cannot do the job. Use a named
  session
  (`export AGENT_BROWSER_SESSION="$(agent-browser session id --scope worktree --prefix <task>)"`)
  so a run cannot hijack the page a human or another agent left open in the
  shared default session. **One carve-out:** the run-desktop harness
  (`.claude/skills/run-desktop/`) owns its own Chromium driver (playwright-core),
  for headless/remote containers where Electron cannot launch and for scripted
  REPL driving of the real renderer bundle through that harness.
  **A Chrome you start yourself** — the paired phone above all — is
  `node scripts/stand/phone.mjs start --launch <stand id>` (AGENTS.md → *A local stand*), never a
  hand-typed `Google Chrome for Testing --remote-debugging-port=…`: without
  `--use-mock-keychain --password-store=basic` macOS asks the user for their
  login Keychain ("Chromium Safe Storage"). agent-browser and Playwright add
  those flags to their own launches.

- **Guard added on one path — sweep sibling paths for bypasses.** When a change
  adds a guard or cleanup obligation on one call path (a claim/release pair,
  validation, dedup, an auth check), before finishing sweep every sibling path
  that reaches the same protected operation — including failure branches that
  exit before the happy path completes — and confirm each one passes through
  the guard or releases the obligation.

- **"Verified" means observed on the instance the USER runs.** The observation
  must come from their launched app, the daemon their app is actually talking
  to, the real renderer bundle — never a daemon you booted yourself, a temp
  userData dir, or a spec you wrote to check with. Name the instance and how
  you reached it. A component spec is a proxy too, so renderer edits are NOT
  exempt — drive the real bundle. When the remaining step is the user's, say
  "waiting on <step>", never "fixed".
  - **Rebuild + relaunch is normally enough.** `pnpm dev` runs `apps/daemon/dist/main.js`, and `DaemonSupervisor` replaces a daemon whose pidfile entry stamp differs from that build (`mayAdopt`, `apps/ui/src/main/daemon-supervisor.ts`).
  - **Fallback: kill the pid in `<userData>/daemon.json`, only when `isBusy` is
    false** and a stale daemon is still adopted because (a) the pidfile's
    `entry.path` is not the `dist/main.js` you just built (e.g. a
    `pnpm daemon:dev` daemon running TypeScript source holds the pidfile) or (b)
    either mtime stamp is unreadable. After a kill, relaunch, re-check, and state
    which build you observed.
  - **If `isBusy` is true or errors, do NOT kill.** The daemon is probably running
    another window's turn, and a killed in-flight turn is unrecoverable — which is
    why `DaemonSupervisor` refuses to replace a busy daemon. Say "waiting on <the
    busy run>" or ask the user.

## Constraints

Hard local-first / security rules are stated once: in AGENTS.md →
*Constraints (local-first & security)*, and in full in
`.claude/rules/network-constraints.md` — read those rather than this one.
