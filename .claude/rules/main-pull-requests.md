---
description: Electron main reading, following and merging pull requests through gh and glab
paths:
  - "apps/ui/src/main/pull-request*"
  - "apps/ui/src/main/code-account-env*"
  - "apps/ui/src/main/project-code*"
  - "apps/ui/src/main/daemon-keepalive*"
  - "apps/daemon/src/v1/agents/utils/code-account-env*"
  - "apps/daemon/src/v1/tasks/services/task-merge*"
---
# Pull requests in Electron main

- Nothing unreadable is ever reported as open.
- **Which GitHub account** (`code-account-env.ts`): every `gh` call and git network command about a project asks the daemon first (`resolveCodeAccounts`), and a batch of pull requests is split by the answer. No answer reads as unread and refuses a merge. It never goes on as the active account. A new copy is fetched as the project of its card or schedule, not of the folder.
- `endsCard` (the merge watcher) is a twin of the daemon's `mergedSince`.
- **Merging** (`pull-request-merge.ts`): the app's only write to a host, held to `network-constraints.md`, item 1. What a merge answers is a fresh reading after the command, never the exit code: `gh` exits 0 on a pull request merged before, and a command cut off may have merged.
- What a check, a job or a merge status means is read in one place per host (`pull-request-github-checks.ts`, `pull-request-gitlab-checks.ts`), for the row and for following alike. GitLab's `MERGEABLE` can stand on a failed pipeline and `MANUAL` hides a failed job, so neither is ever read alone. A changed GraphQL selection for GitLab is measured again (`complexity`: gitlab.com refuses a query over 250).
- `PullRequestInfo.landing` is null when the host did not answer it all; the pull request's row then says nothing rather than guessing.
