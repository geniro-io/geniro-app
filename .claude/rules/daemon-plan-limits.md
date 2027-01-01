---
description: Plan limits — the account-keyed plan-limits ledger and each CLI's reader
paths:
  - "apps/daemon/src/v1/agents/**/plan-limits*"
  - "apps/daemon/src/v1/agents/adapters/**/*plan-limits*"
  - "apps/daemon/src/v1/teams/**/pool-cooldowns*"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/v1/agents/**/used-accounts*"
  - "apps/daemon/src/v1/agents/**/turn-account*"
  - "apps/ui/src/renderer/chats/*plan-accounts*"
  - "apps/daemon/src/v1/agents/services/chat-metrics*"
---
# Plan limits

- A reading that starts the user's CLI runs their start hooks too. `ChatMetricsService.planReader` is the one place that decides whether an ask would start the CLI and whether it may.

## Every account of a team chat

- Never put a past turn or a running process under the account its folder is pinned to today. An account known only from old rows that do not say which account they ran on is listed, and no CLI is ever started for it, but for the lead's newest, which its own readout has always refreshed (user decision).
- The route that reads one account asks only about an account the run used: it runs a CLI in a folder the client names.
