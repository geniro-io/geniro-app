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

- `v1/handoff` resolves and never runs; never reintroduce a PTY mirror. For a chat on a machine the machine resolves it, and answers the `geniro continue` that runs it there: the sign-in stays on it (`…/launch`, its main alone). `shell-line.ts` and the UI's `open-terminal.ts` are twins.
- Reaping a sign-in re-confirms each child before killing its group.
- A sign-in with its browser on another computer (`browser: 'elsewhere'`): the CLI's page is kept through `BROWSER`, and what the browser brought back goes to the CLI's own port here, on whichever loopback address it listens.
- claude answers "not logged in" both for a missing Keychain item and for one macOS refuses, so a refused turn asks `SavedLoginService`: `security find-generic-password` with its stdout thrown away, never polled, reading only its exit status.
- An error with `recovery: 'cli-login'` names the account its own turn ran on.

## Importing CLI conversations

- Every adapter applies the session query itself or declares `contentSearchUnavailableReason`, and states its bounds in `partialReason`.
- cursor sessions are listed under a throwaway profile and imported as a COPY. The import is prepared before the run row exists.
- An imported chat settles `completed`, announced as `restored` with `noTerminalItem`, so it earns no unread mark.
