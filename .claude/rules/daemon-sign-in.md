---
description: Handing a conversation to the terminal and waiting for it back, a CLI's sign-in, each account's login, importing CLI conversations
paths:
  - 'apps/daemon/src/v1/auth/**'
  - 'apps/daemon/src/v1/handoff/**'
  - 'apps/daemon/src/v1/agents/**/terminal-conversations*'
  - 'apps/daemon/src/v1/agents/**/claude-terminal*'
  - 'apps/daemon/src/v1/agents/**/account-sign-ins*'
  - 'apps/daemon/src/v1/agents/**/saved-login*'
  - 'apps/daemon/src/v1/agents/**/imported-*'
  - 'apps/daemon/src/v1/agents/adapters/utils/session-search*'
  - 'apps/daemon/src/v1/agents/adapters/**/*session*'
  - 'apps/ui/src/main/open-terminal*'
  - 'apps/ui/src/shared/keychain-unreadable*'
---

# Sign-in, handoff and imported conversations

- `v1/handoff` resolves and never runs; never reintroduce a PTY mirror. `shell-line.ts` and the UI's `open-terminal.ts` are twins.
- One Claude conversation is worked on in one place at a time (user decision): two processes on one session each write their own branch of it, and the next resume keeps only one. Every path that starts a turn on a session goes through `TerminalConversations.beforeTurn`: it waits while the user has the conversation open in a terminal, then replaces a kept process when the conversation grew outside Geniro. Nobody's terminal is closed and no press skips the wait (user decision).
- Geniro's own process does not stay in such a conversation: a background command or a sub-agent that ends would wake it into a turn of its own. It is closed at the next look (`TERMINAL_LOOK_MS`) once it answers no turn, a held one included, and the chat says what that stopped (user decision).
- That a terminal is open is read from Claude's own live-session record, and only while its process lives with the recorded start time: a terminal that was killed never holds a chat.
- A turn that waits is held in the daemon, the user's own message too, since a window can be reloaded and a phone asleep when the terminal is closed (user decision). What it has to give stays on the run (`Run.terminalWaits`) until its agent took the prompt. A message to a callee that waits is held the same way and goes into its turn once that starts. A Stop, an archive, a stopped call and a declined continuation take a waiting message back: its row reads "Not sent" and offers Resend (`ItemDao.markUndelivered`). Whatever stopped the daemon, the turn waits on at the next boot: no agent had read it, so this is no continuation of cut-off work (`daemon-teams-passes.md`). A team run still asks the user first where it always does.
- `v1/handoff` gives out the command for a CLI with no `heldFlag` only while the agent is at rest.
- Reaping a sign-in re-confirms each child before killing its group.
- claude answers "not logged in" both for a missing Keychain item and for one macOS refuses, so a refused turn asks `SavedLoginService`: `security find-generic-password` with its stdout thrown away, never polled, reading only its exit status.
- An error with `recovery: 'cli-login'` names the account its own turn ran on.

## Importing CLI conversations

- Every adapter applies the session query itself or declares `contentSearchUnavailableReason`, and states its bounds in `partialReason`.
- cursor sessions are listed under a throwaway profile and imported as a COPY. The import is prepared before the run row exists.
- An imported chat settles `completed`, announced as `restored` with `noTerminalItem`, so it earns no unread mark.
