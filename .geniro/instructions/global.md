# Custom Instructions

Rules for the Geniro plugin's skills in this repository. Commands, conventions and hard rules are in `AGENTS.md`.

## Rules

- **Browser automation is `agent-browser`, the CLI, not a built-in tool**: driving
  the renderer, reproducing a UI bug, a verification screenshot, any web page.
  Load its guide first (`agent-browser skills get core`; `electron` for the
  Electron shell, `dogfood` for exploratory QA). Other web tools stay unused
  unless it genuinely cannot do the job. Use a named session
  (`export AGENT_BROWSER_SESSION="$(agent-browser session id --scope worktree --prefix <task>)"`)
  so a run cannot take over the page a person or another agent left open.
  - The run-desktop harness (`.claude/skills/run-desktop/`) keeps its own Chromium
    driver, for containers where Electron cannot launch.
  - The paired phone is `node scripts/stand/phone.mjs` (`scripts/stand/README.md`),
    never a hand-started Chrome.
- **A guard added on one path: sweep its siblings.** When a change adds a guard or
  a cleanup obligation on one call path (a claim/release pair, validation, dedup,
  an auth check), check every sibling path that reaches the same operation,
  failure branches included, and confirm each passes the guard or releases the
  obligation.
- **"Verified" means observed on the instance the USER runs**: their launched app,
  the daemon it talks to, the real renderer bundle; never a daemon you booted, a
  temp userData dir or a spec you wrote. Name the instance and how you reached it.
  When the remaining step is the user's, say "waiting on <step>", never "fixed".
  - A rebuild and a relaunch are normally enough: `DaemonSupervisor` replaces a
    daemon whose entry stamp differs from the build (`mayAdopt`).
  - Kill the pid in `<userData>/daemon.json` only when `isBusy` is false and a
    stale daemon is still adopted. Then relaunch, re-check and state which build
    you observed.
  - **If `isBusy` is true or errors, do NOT kill**: a killed in-flight turn is
    unrecoverable. Say "waiting on <the busy run>" or ask the user.
