---
description: Chats in a vendor's cloud — the place, turns without a process, stop, detach, and what such a chat never does
paths:
  - "apps/daemon/src/v1/agents/adapters/cloud/**"
  - "apps/daemon/src/v1/agents/adapters/codex/codex-cloud*"
  - "apps/daemon/src/v1/agents/adapters/codex/utils/codex-cloud*"
  - "apps/daemon/src/v1/agents/**/cloud*"
  - "apps/daemon/src/v1/teams/services/cloud-agent-starts*"
  - "apps/ui/src/main/cloud-source*"
  - "apps/ui/src/renderer/chats/cloud-*"
  - "apps/ui/src/renderer/chats/run-cloud*"
  - "apps/ui/src/renderer/chats/place-select*"
  - "apps/ui/src/renderer/settings/agent-cloud*"
---
# Chats in a vendor's cloud

Cursor and Grok share one cloud (`adapters/cloud/`, the Cloud Agents API, one key); Codex has its own, through `codex exec --cloud` (`adapters/codex/codex-cloud.session.ts`). What reaches the network: `network-constraints.md`, item 13.

## The place

- `Run.location` is null for this Mac and `cloud` for the vendor of the chat's CLI. It is set at the start and never changes. A chat in a cloud has no `cwd`, so an older Geniro refuses it instead of running it here; its folder is in `Run.remoteState`.
- **Never fall back to this Mac.** Remote work off, no key, a CLI too old or a sign-in that will not do refuses the start and names the place (`CloudChatsService.placeNew`, `assertUsable`), before a row is written.
- Geniro never pushes. The start carries what Electron main read of the folder (`cloudSource`): the repository at `origin` and the branch checked out. A cloud that starts from a branch refuses one that is not at `origin`; Codex takes a GitHub repository and no branch, and the screen says so. A card and a schedule start from the default branch at `origin` and get no worktree.
- What stays on the Mac (uncommitted files, unpushed commits) is said over the box before Send.
- A card or a schedule whose repository does not say its default branch (`origin/HEAD`) is refused with the command that asks for it. Never guess `main` or `master`: nobody is there to correct it.
- Whether a cloud can be used is one answer per CLI and profile (`CloudChatsService.placeOf`: its key, its sign-in), for the menu, an agent's page, the model list and the start alike. `GET /v1/clouds` gives it under the default profile, `GET /v1/clouds/:agent` under the one picked; a cloud that cannot be used is not offered and asked for no models.
- The model is fixed once the conversation has begun: neither vendor takes one with a later message.
- `GET /v1/clouds` lists the places; `clouds_changed` says to read it again. Nothing remembers the place of a chat: every new one starts on this Mac unless its saved agent or saved setup names a cloud.

## A turn

- It is an `AgentSession` with no process of ours for the API, and a `codex` child for Codex. Registries, rows and screens are those of any turn.
- A row and the place in the vendor's stream it came from are written in one transaction (`cloudState` on the event), so a restart repeats no row and loses none.
- **Leaving is not stopping.** A quit, an update or a restart calls `detach()`: the API's stream is closed, Codex's command gets SIGTERM, which leaves its cloud working. The Stop button alone cancels: the API's cancel, or exactly one SIGINT to Codex, then up to 30 s for its end. Never SIGTERM or SIGKILL before that.
- After a boot `watchClouds` attaches to every turn left running, also with remote work off: nothing else would end it. It is never marked failed, continued with a note or read as cut off by a crash. A stand attaches to nothing and closes it as interrupted, since its database may be a copy of a real profile's: check a restart with `--no-stand-mode`.
- **A message sent into a run is kept by itself** (`CloudState.deliveries`), written before it is sent. The vendor puts one behind the run (`queued`), or into the next when the run ended first (`steered`), so the runs are read in order from its own list. The turn ends as done only once every message has a run; one with no run or no reply ends it as `not-confirmed`. What each run used and opened is counted before the step to the next and written with it.
- **A Stop is done only on the vendor's word.** Codex leaves with 1 and no words once its cloud has interrupted the turn; an `Error:` line or the 30 s passed is `not-confirmed`, and `stopping` stays in the state.
- **Nothing unclear is repeated.** Creating an agent carries an id of ours, so that one call is repeated safely. A message into a conversation, and any Codex start, is not: with no answer it ends as `not-confirmed`.
- A turn whose end nobody here saw is `cancelled` with `cloud.outcome` (`not-confirmed`, `unknown`, `asked`), which every surface reads first (`cloudOutcomeWords`). It counts as neither done nor failed.
- A question Codex asks ends its command and can be answered only on the vendor's page: Geniro raises its own flag (`raiseByGeniro`), and the user's next message lowers it.
- Codex takes no message during a turn (`takesMessages: false`): it waits in the queue.

## Closing a cloud

Turning remote work off and taking the key away go through one route, `POST /v1/clouds/close` (`CloudClosingService`), since only the daemon knows what works there.

- No turn starts there meanwhile. It answers with the chats still at work, stops only those the user was shown, waits for each to end, reads the list again, and until it is empty changes nothing. A list that cannot be read is a failure, never an empty one.
- A stop nobody confirmed is asked for again (the API) and otherwise passed only on the user's word that they looked (`sure`).
- A key of another account is refused while an agent works under the one kept.
- `PUT /v1/clouds/config` is main's push of the setting, not a way to turn it off.

## What such a chat does not have

- None of Geniro's MCP tools, memory, knowledge or connections, no folder, terminal, processes, permission cards or context readings. It keeps the vendor's own approvals.
- No other agent beside it: a team with such a member, an agent called into a chat, a pool and an epic refuse it by name. A saved agent there is a plain chat holding a copy of the agent (`CloudAgentStartsService`), never a team run.
- A cloud turn holds the daemon off its idle exit, since the rest of the answer would be lost, and never holds the Mac awake.
- Spend is the tokens the vendor names. All zeros are "not measured", never 0.
- A red check of its pull request starts no turn by itself: that would spend the vendor's money unasked.
- Archiving or deleting one at work asks first and stops its agent; a sweep, a schedule and the manager leave it.

## The double

`agents/__tests__/fake-cloud-agents.ts` and `fake-codex-cloud.ts` answer as the vendors' documents say. Codex's words and exits are read in `codex-rs/exec` of 0.177.4 (`remote.rs`, `lib.rs`). The API was never asked with a real key, nor the Codex cloud with a real task: re-check `main.cloud.boot.spec.ts` against a live answer before relying on more than it shows. `GENIRO_CLOUD_API_URL` points a development daemon at the double; the key then goes to the profile's file, never the user's Keychain.
