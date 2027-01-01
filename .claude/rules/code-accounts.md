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

- The logins are `gh`'s and `glab`'s own, listed by the daemon (`v1/code-accounts`) and never stored.
- A sign-in leaves the account `gh` works as where it stood, unless GitHub is known to refuse that one (user decision). Hiding the window on macOS ends the sign-in too (`onWindowClosed`); losing focus does not.
- **Use by default** never touches `gh`'s own active account: the choice is Geniro's (`daemon-github-account.md`). Choosing the account `gh` itself uses stores none, so the default follows Terminal again.
- **Run task** (user decision) warns only of a missing login or CLI at the host of the folder's repository, or, at GitHub, of an account GitHub says cannot push there, always with one press: a menu of the accounts that can, even of a single one, or **Add account** where none can. On a paired device, in a folder no thread works in, one plain line says that this was not checked: the accounts alone never tell which one a repository needs.
