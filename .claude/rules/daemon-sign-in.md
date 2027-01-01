---
description: Handing a conversation to the terminal, a CLI's sign-in, each account's login, importing CLI conversations
paths:
  - "apps/daemon/src/v1/auth/**"
  - "apps/daemon/src/v1/handoff/**"
  - "apps/daemon/src/v1/agents/**/account-sign-ins*"
  - "apps/daemon/src/v1/agents/**/saved-login*"
  - "apps/daemon/src/v1/agents/**/imported-*"
  - "apps/daemon/src/v1/agents/adapters/utils/session-search*"
  - "apps/daemon/src/v1/agents/adapters/**/*session*"
  - "apps/ui/src/main/open-terminal*"
  - "apps/ui/src/shared/keychain-unreadable*"
---
# Sign-in, handoff and imported conversations

- `v1/handoff` resolves and never runs; never reintroduce a PTY mirror. `configDir` travels as env. `shell-line.ts` / `open-terminal.ts` are twins. codex uses `fork` while geniro's process may hold the thread.
- `v1/auth` sign-in runs under `/usr/bin/script`; the reap re-confirms each child before killing its group.
- `AccountSignIns` (`v1/agents`) is the one record of each account's login, in memory only. The newest evidence wins, judged by when it was taken. Once a refused turn contradicts a status reading, later status readings no longer free the account until a turn or a sign-in does (`statusDoubted`). What a run needs signed in is answered from what is already known (`ui-chats-dock.md` → _The dock above the composer_).
- claude answers "not logged in" both for a missing Keychain item and for one macOS refuses, so a refused turn asks `SavedLoginService`: `security find-generic-password` with its stdout thrown away, never polled, reading only its exit status: 0 is handed over, 44 is no such login, anything else is macOS refusing it. A sign-in for an unreadable account opens no browser.
- An error with `recovery: 'cli-login'` names the account its own turn ran on.

## Importing CLI conversations

- Every adapter applies the session query itself or declares `contentSearchUnavailableReason`, and states its bounds in `partialReason`.
- cursor sessions are listed under a throwaway profile and imported as a COPY. The import is prepared before the run row exists.
- An imported chat settles `completed`, announced as `restored` with `noTerminalItem`, so it earns no unread mark. Commands still open in it are closed without reading the process table: they were started outside Geniro.
