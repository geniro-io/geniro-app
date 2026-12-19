# agents/

Everything that runs a CLI agent for a thread: starting its turns, reading what it prints, keeping its rows. Where a task lives is in `docs/code-map.md`; this file is how a turn travels through the module, so you know which layer a change belongs to.

## From a message to a row on the screen

1. `controllers/chat.controller.ts` takes the request; `services/chat.service.ts` runs the thread and starts a turn through `services/message-send.service.ts`, the one replay boundary for chat, team and call-message sends.
2. `services/agent-adapter.registry.ts` picks the CLI's adapter under `adapters/<cli>/`, which starts the process (`utils/spawn-cli.ts`, with `utils/child-env.ts` building its environment) and turns its output into normalized events (`adapters/adapter.types.ts`).
3. `utils/event-to-item.ts` maps an event to the row it becomes; the single chat and the team executor share it.
4. `utils/persist-item.ts` is the one persist-then-emit: it allocates the `seq` (`services/item-seq.allocator.ts`), writes the row (`dao/item.dao.ts`) and publishes it on `services/agent-events.bus.ts`.
5. `../notifications/gateways/notifications.gateway.ts` sends each published row to the run's socket room as `item`; the renderer's `apps/ui/src/renderer/daemon-client.ts` receives it.
6. `utils/item-wire.ts` is how stored rows leave the daemon on every read route.

## Reading the file names

- `services/*.broker.ts`: one broker per kind of geniro tool sink (`.claude/rules/daemon-host-tools-*.md`). `*.registry.ts` holds process-wide state, `*.bus.ts` an event stream.
- `utils/host-*`: the daemon's side of geniro's own tools. `utils/run-*`: what a run's columns and folds mean (`.claude/rules/daemon-run-state.md`). `utils/artifact-*`: published pages.
- `services/chat.service.ts` and `dao/run.dao.ts` are hubs: no rule names them all, so open the rules `apps/daemon/AGENTS.md` lists under "Hub files" before changing one.
- Specs sit beside their file; shared fixtures are in `__tests__/`.
