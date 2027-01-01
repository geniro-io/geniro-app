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
---
# Plan limits

- They are the ACCOUNT's: the ledger (`utils/plan-limits-ledger.ts`) is keyed by CLI plus the account's config directory, in memory only.
- A real reading beats a newer `estimated` one for `REAL_READING_PREFERRED_MS`, except on the readout's refresh press. An estimate never reads under what the account already reached in the same window.
- A conversation whose own process is gone may ask another live kept process of the same CLI and account for the plan; the context breakdown is its own and is never asked of another.
- With no live process, only the readout's REFRESH takes a one-shot reading, for a CLI that declares `oneShot`, through `runCommand` under the account's config directory and only with `mayProbe`. An ordinary open, the turn-end prewarm and the idle farewell never spawn one. An empty answer keeps the held reading.
- A reading that starts the user's CLI runs their start hooks too. `ChatMetricsService.planReader` is the one place that decides whether an ask would start it, whether it may, and gives it one of two places (`probePlan`), whoever asks; overlapping ones of an account share one. A CLI whose every reading starts it (`startsCli`, grok) is started by a person opening one agent's readout or pressing Refresh, never by a turn ending.
- "The account has none" (`NO_PLAN_LIMITS`) is an answer, never the same as no answer: codex says it by refusing an API-key account.
- cursor's limits come from its account channel (`utils/cursor-plan-limits.utils.ts`; `network-constraints.md` item 1); a period with no `planUsage` is `NO_PLAN_LIMITS`.

## Every account of a team chat

The ring of a team's own conversation with several agents lists every account they took a turn on (`GET …/plan-limits`, `chats/plan-accounts.tsx`) and states the whole chat's spend; every other readout is one agent's and unchanged.

- Which accounts: `utils/used-accounts.ts`, from the run's rows and live processes. An account counts once a CLI process started on it, and it is the one that process started on: `AgentSessionRegistry` reads the folder's pin as it spawns and keeps it, and the turn's ending carries it (`turnAccount`, `utils/turn-account.ts`, never on the wire), as does the row that hands a turn on, which writes no ending. Null there says no process started. Never put a past turn or a running process under the pin of today. Only rows from before the key are read through the run's snapshot and that pin; a memberless ending is the whole run's. Such a row may name an account nobody ran on, so it lists it and never lets a CLI be started for it (`startable`, `mayStartCliFor`), but for the lead's newest, which its own readout has always refreshed (user decision 2027-01-01); the row on screen then promises no Refresh.
- The list asks no CLI and is the only thing drawn. Each account is asked by itself (`POST …/plan-limits/read`), which answers what it came to and never who works there, and the list is read again; so a silent one holds back none and a late answer takes nobody off a row. What the daemon was asked before it went away changes nothing once it is back. The route asks only about an account the run used: it runs a CLI in a folder the client names. It answers `asking` before the client's 30 seconds are over, waits for a place included, and asking again joins the same read.
- `mayStart` is the client's word that the CLI may be started: a press of Refresh, and at most once an opening for an account whose reading is over five minutes old. Never for one nobody has read.
- The lead's own metrics read then leaves the plan out (`plan=false`), or its account would be asked twice.
- The ring of such a team is there before its lead has any context reading, empty, since the list and the spend do not wait for one. The lead's row opens by itself only where the first list holds its figures: opened by an answer it would push every row away.
- An account is full by the windows that cover the models worked with on it now (`limiting`), each member's newest turn or the ones it runs: another model's spent window, one a member left included, stops nobody here. Not read, no answer and no limits are three different words, never 0%.
