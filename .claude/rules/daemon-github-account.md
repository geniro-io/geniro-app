---
description: A project's GitHub account in every process Geniro starts, and commit marking
paths:
  - "apps/daemon/src/v1/agents/**/code-account*"
  - "apps/daemon/src/v1/agents/**/commit-*"
  - "apps/daemon/src/v1/agents/**/child-kill-guard*"
  - "apps/daemon/src/v1/agents/utils/child-env*"
  - "apps/daemon/src/v1/code-accounts/**"
---
# GitHub account and commit marking

## GitHub account

- A project's GitHub account (`Project.githubAccount`, else the default of Settings) reaches a process only as env (`codeAccountEnv`). Its `bin/gh` checks the account's token before every call with `--no-refresh`: this step may be killed, and the call itself renews the token. The check runs under settings that name no account (`.none`), or the folder's stand-in token would answer. No answer about the token is never read as signed out: `gh` says "no oauth token found" also after giving up on the Keychain. The user's `~/.config/gh`, global git config and active account are never written.
- **It fails closed**: never fall back to the active account, whatever the timing. `gh` answers for a user without a token with the ACTIVE account's, so an account that cannot be used gets a folder with a token GitHub refuses. In git the credential helper is followed by one that answers `quit=true`, since a helper that only fails sends git on to an askpass or a prompt. Two settings keep a `~/.netrc` login from being sent, `http.proactiveAuth` and `http.emptyAuth`. Never drop either: each covers the other.
- Every place that starts a process for a project asks `CodeAccountService`, a new one too. The user's own terminal tabs do not.
- Not covered: a command that names another `gh` by its path or sets `GH_TOKEN` itself, the handoff's command in the user's own shell, an SSH host alias, a token inside a remote's address, a user's own `insteadOf` rule longer than the first letter of an owner, and `~/.netrc` where a repository's config turns both `http` settings off for its exact address (`emptyAuth` alone with git before 2.46).

## Commit marking

- Commit marking does not cover an absolute `/usr/bin/git` and a git alias.
