---
description: Electron main reading, following and merging pull requests through gh and glab
paths:
  - "apps/ui/src/main/pull-request*"
  - "apps/ui/src/main/code-account-env*"
  - "apps/ui/src/main/project-code*"
  - "apps/ui/src/main/daemon-keepalive*"
---
# Pull requests in Electron main

- `pull-requests.ts` (`gh`, `glab`) fails closed: every ref comes back, with `pullRequest: null` and its reason (`access` with the fixing command, or `unread`: `rate-limit`, `failed`, `not-found`, `too-many`). Nothing unreadable is ever reported as open. After an empty answer the next question is about another repository while one is left, so one that times out by itself never silences the rest; two empty answers in a row end the reading for that account or server, and the rest take the same reason (`pull-request-sweep.ts`). Only the running read stops: the next one asks again at once. The same pull requests are never read twice at once: a request made meanwhile gets one read after it, never the running one's answer. A refused login (HTTP 401, which a signed-out chosen account's folder gives on purpose) is `signed-out`, never no answer.
- **Which GitHub account** (`code-account-env.ts`): every `gh` call and git network command about a project asks the daemon first (`resolveCodeAccounts`), and a batch of pull requests is split by the answer. No answer reads as unread and refuses a merge; it never goes on as the active account. A new copy is fetched as the project of its card or schedule, not of the folder. A chosen account's `gh` is the one in its folder (`accountBinary`).
- **Merge watcher**: a card is reported merged only once none of its pull requests is open or unreadable, and only for a merge after its `lastDoneAt` (`endsCard`, twin of the daemon's `mergedSince`). The daemon moves the card.
- **States for team notes** (`pull-request-state-watcher.ts`): only those the daemon calls due.
- **Followed pull requests** (`pull-request-follow-watcher.ts`, a loop of its own): what the daemon calls due, one host beside the others, within the limit of `network-constraints.md`, item 1. A host that refuses or fails is held on its own (`pull-request-follow-reader.ts`), and what is not read is not reported, so it stays due. It decides nothing: the daemon does (`daemon-pull-requests.md` → _Following_). The daemon is kept alive while one is followed (`daemon-keepalive.ts`).
- **Merging** (`pull-request-merge.ts`): the app's only write to a host, held to `network-constraints.md`, item 1. What it answers is a fresh reading after the command, never the exit code: `gh` exits 0 on a pull request merged before, and a command cut off may have merged. Until the host confirms, a second press is refused.
- What a check, a job or a merge status means is read in one place per host (`pull-request-github-checks.ts`, `pull-request-gitlab-checks.ts`), for the row and for following alike. A status not named there has not finished. GitLab's `MERGEABLE` can stand on a failed pipeline and `MANUAL` hides a failed job, so neither is ever read alone. A changed GraphQL selection for GitLab is measured again (`complexity`: gitlab.com refuses a query over 250).
- `PullRequestInfo.landing` is null when the host did not answer it all; the row then says nothing rather than guessing.
