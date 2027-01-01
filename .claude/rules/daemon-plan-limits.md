---
description: Plan limits — the account-keyed plan-limits ledger and each CLI's reader
paths:
  - "apps/daemon/src/v1/agents/**/plan-limits*"
  - "apps/daemon/src/v1/agents/adapters/**/*plan-limits*"
  - "apps/daemon/src/v1/teams/**/pool-cooldowns*"
  - "apps/daemon/src/v1/agents/**/agent-session*"
  - "apps/daemon/src/v1/agents/**/used-accounts*"
  - "apps/ui/src/renderer/chats/*plan-accounts*"
---
# Plan limits

- They are the ACCOUNT's: the ledger (`utils/plan-limits-ledger.ts`) is keyed by CLI plus the account's config directory, in memory only.
- A real reading beats a newer `estimated` one for `REAL_READING_PREFERRED_MS`, except on the readout's refresh press. An estimate never reads under what the account already reached in the same window.
- A conversation whose own process is gone may ask another live kept process of the same CLI and account for the plan; the context breakdown is its own and is never asked of another.
- With no live process, only the readout's REFRESH takes a one-shot reading, for a CLI that declares `oneShot`, through `runCommand` under the account's config directory and only with `mayProbe`. It starts the user's CLI with their start hooks, so at most two run at once, whoever asks (`probePlan`), and overlapping refreshes of an account share one. An ordinary open, the turn-end prewarm and the idle farewell never spawn one. An empty answer keeps the held reading.
- "The account has none" (`NO_PLAN_LIMITS`) is an answer, never the same as no answer: codex says it by refusing an API-key account.
- cursor's limits come from its account channel (`utils/cursor-plan-limits.utils.ts`; `network-constraints.md` item 1); a period with no `planUsage` is `NO_PLAN_LIMITS`.

## Every account of a team chat

The ring of a team's own conversation with several agents lists every account they took a turn on (`GET …/plan-limits`, `chats/plan-accounts.tsx`) and states the whole chat's spend; every other readout is one agent's and unchanged.

- Which accounts: `utils/used-accounts.ts`, from the run's rows and live processes. A turn's ending names the folder it ran under (`turnConfigDir`, never on the wire), since a member's profile can change in the run; older rows are read through the run's snapshot. A backup nobody ran on is never listed.
- The list asks no CLI and each account is then asked by itself (`POST …/plan-limits/read`), so a silent one holds back none. The route asks only about an account the run used: it runs a CLI in a folder the client names.
- `mayStart` is the client's word that the CLI may be started: a press of Refresh, and at most once an opening for an account whose reading is over five minutes old. Never for one nobody has read. A CLI whose every reading starts it (`startsCli`, grok) is held to the same.
- The lead's own metrics read then leaves the plan out (`plan=false`), or its account would be asked twice.
- An account is full by the windows that cover the models used on it (`limiting`): another model's spent window stops nobody here. Not read, no answer and no limits are three different words, never 0%.
