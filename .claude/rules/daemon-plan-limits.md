---
description: Plan limits — the account-keyed plan-limits ledger and each CLI's reader
paths:
  - 'apps/daemon/src/v1/agents/**/plan-limits*'
  - 'apps/daemon/src/v1/agents/adapters/**/*plan-limits*'
  - 'apps/daemon/src/v1/teams/**/pool-cooldowns*'
  - 'apps/daemon/src/v1/agents/**/agent-session*'
---

# Plan limits

- They are the ACCOUNT's: the ledger (`utils/plan-limits-ledger.ts`) is keyed by CLI plus the account's config directory, in memory only.
- A real reading beats a newer `estimated` one for `REAL_READING_PREFERRED_MS`, except on the readout's refresh press. An estimate never reads under what the account already reached in the same window.
- A conversation whose own process is gone may ask another live kept process of the same CLI and account for the plan; the context breakdown is its own and is never asked of another.
- With no live process, only the readout's REFRESH press takes a one-shot reading, for a CLI that declares `oneShot`, through `runCommand` under the account's config directory and only with `mayProbe`. Overlapping refreshes share one. An ordinary open, the turn-end prewarm and the idle farewell never spawn one. An empty answer keeps the held reading.
- cursor's limits come from its account channel (`utils/cursor-plan-limits.utils.ts`; `network-constraints.md` item 1); a period with no `planUsage` is `NO_PLAN_LIMITS`.
