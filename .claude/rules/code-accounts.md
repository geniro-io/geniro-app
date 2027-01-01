---
description: GitHub and GitLab logins — who owns them, the one sign-in controller, the default account, what Run task warns of
paths:
  - "apps/ui/src/renderer/code-accounts/**"
  - "apps/ui/src/renderer/tasks/run-task-sign-in*"
  - "apps/ui/src/renderer/settings/integrations*"
  - "apps/ui/src/renderer/settings/code-accounts*"
  - "apps/daemon/src/v1/code-accounts/**"
---
# GitHub and GitLab accounts

- The logins are `gh`'s and `glab`'s own, listed by the daemon (`v1/code-accounts`) and never stored. `code-accounts/use-code-accounts.ts` reads them and `use-code-sign-in.ts` is the one controller of a sign-in, for setup's code step, Settings → Integrations and **Run task** alike; the code is drawn by `components/device-code-panel.tsx`. The browser opens on the user's press, on the device they hold.
- Only an answer that names the login says signed out. No network or no answer reads "Couldn't check" over the logins last known, with no Sign in.
- A sign-in leaves the account `gh` works as where it stood, unless GitHub is known to refuse that one (user decision), ends when its screen goes away or the window is closed (on macOS that only hides it: `onWindowClosed`), never when it loses focus, and is joined, never doubled, by a second press. When `gh` would not go back, the sign-in ends with a line that says so.
- **Use by default** never touches `gh`'s own active account: the choice is Geniro's (`daemon-github-account.md`). Choosing the account `gh` itself uses stores none, so the default follows Terminal again. A chosen default that is signed out keeps its row, with **Stop using by default**. It and **Sign out…** name the projects they change.
- **Run task** (user decision) warns only of a missing login or CLI at the host of the folder's repository, or, at GitHub, of an account GitHub says cannot push there, always with one press: a menu of the accounts that can, even of a single one, since the row cannot hold every login whole, or **Add account** where none can. It is silent about a host neither CLI knows and an access that was not read, and never holds the run. On a paired device, in a folder no thread works in, one plain line says that this could not be checked there: the accounts alone never tell which one a repository needs.
