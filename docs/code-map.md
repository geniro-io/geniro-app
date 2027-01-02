# Code map

Where a task lives: the files to open first, the rule to read before editing, and the layer it crosses into. Rule names are files of `.claude/rules/`.

## Conventions that find things

- A file's spec sits beside it with the same base name (`<name>.spec.ts`, `<Name>.spec.tsx`); `*.stories.tsx` is a component's catalog entry, `__tests__/` holds shared helpers. `chats/Chats.spec.tsx` and `teams/Teams.spec.tsx` are the nets for their whole page.
- Daemon: `v1/<module>/` holds `controllers/ services/ dao/ dto/ entity/ utils/` and `<module>.types.ts` (the wire shapes). A tool agents call is one directory, `mcp/tools/<tool-name>/`. `services/*.broker.ts` is one kind of tool sink, `*.registry.ts` process-wide state, `utils/host-*` the daemon's side of geniro's own tools.
- UI: pages are PascalCase, everything else kebab-case; `use-*` is a hook, `*-payload.ts` parses one kind of transcript row, `*-store.ts` is state outside React. Shared components live in `components/` and `components/ui/`.
- The Chats, Teams and App screens are composed in `chats/Chats.tsx`, `teams/Teams.tsx` and `App.tsx` from the parts in `chats/screen/`, `teams/screen/` and `app/`: one hook or pane per concern, named after it. The React Compiler builds them: `react-compiler.md`.
- A hub file serves many areas, so no rule's `paths:` names them all: `chats/Chats.tsx`, `chat.service.ts`, `run.dao.ts`, `item.dao.ts`, `agent-adapter.ts`, `team-executor.service.ts`, `call-broker.service.ts`, `run-team.service.ts`, `team-chat.service.ts`, `project-scope.service.ts`, `projects.service.ts`. Before changing one, open the rule of the area you are changing.

## How one message travels

1. Daemon `agents/controllers/chat.controller.ts` → `agents/services/chat.service.ts`, which starts a turn through `agents/services/message-send.service.ts` (the one replay boundary for chat, team and call sends).
2. The CLI's adapter (`agents/adapters/<cli>/`) starts the process (`agents/utils/spawn-cli.ts`) and turns its output into events (`agents/adapters/adapter.types.ts`).
3. `agents/utils/event-to-item.ts` maps an event to its row, and `agents/utils/persist-item.ts` writes and publishes it, for a chat and a team alike.
4. `notifications/gateways/notifications.gateway.ts` sends it to the renderer's `daemon-client.ts`; REST reads go through `daemon-api.ts`.
5. `chats/use-run-stream.ts` takes the rows for `chats/use-chat-run.ts`; `chats/use-run-state.ts` reads what the run holds as a whole.
6. `chats/durable-transcript.ts` folds the rows and `chats/transcript-groups.ts` groups them; `chats/transcript-item.tsx` and `chats/transcript-row.tsx` draw them.

## UI renderer

Base: `apps/ui/src/renderer/`. Every file here also follows `renderer-components.md` and `renderer-design-system.md`, every file of `chats/` also `ui-chats.md`.

<!-- prettier-ignore -->
| Task | Open first | Rule | Crosses into |
| --- | --- | --- | --- |
| Send, the queue and its counter, Send now, not sent | `chats/screen/use-new-turn.tsx`, `chats/screen/use-follow-ups.tsx`, `chats/follow-up-delivery.ts`, `chats/use-message-queue.ts`, `chats/queued-strip.tsx` (the counter; `chats/queued-strip.spec.tsx`) | `ui-chats-sending.md` | daemon `agents/services/message-send.service.ts` |
| Run status, clocks, context ring, money | `chats/run-status.tsx`, `chats/thread-state.ts`, `chats/chat-header.tsx` | `ui-chats-run-status.md` | daemon `runs/runs.types.ts` |
| The transcript window, scrolling, New messages, jumps | `chats/screen/use-transcript-scroll.tsx`, `chats/use-run-stream.ts`, `chats/scroll-follow.ts`, `chats/use-transcript-jump.ts` | `ui-chats-transcript.md` | daemon `agents/dao/item.dao.ts` |
| How far a thread was read | `chats/use-new-messages-line.ts`, `chats/read-marks.ts`, `chats/read-reports.ts`, `chats/reading-surface.ts` | `ui-chats-transcript.md` | daemon `agents/services/chat.service.ts` (`markRead`), `agents/dao/run.dao.ts` |
| Calls, sub-agents, system chats, the waterfall | `chats/call-block.tsx`, `chats/agent-standing.ts`, `chats/subagent-block.tsx`, `chats/run-waterfall.tsx` | `ui-chats-calls.md` | daemon `teams/services/call-broker.service.ts` |
| Cards agents draw: show_ui, charts, galleries, proposals, buttons | `chats/transcript-groups.ts`, `chats/a2ui-surface.tsx`, `chats/team-proposal-card.tsx` | `ui-chats-cards.md` | daemon `mcp/tools/` |
| The dock: questions and approvals above the composer | `chats/screen/use-request-cards.tsx`, `chats/pinned-requests.tsx`, `chats/approval-card.tsx` | `ui-chats-dock.md` | daemon `agents/utils/standing-questions.ts` |
| Artifact pages | `chats/artifact-frame.tsx`, `chats/use-artifact-sharing.ts` | `ui-artifacts.md` | daemon `mcp/tools/show-artifact/` |
| Shells and detached commands | `chats/shell-activity.ts`, `chats/shell-list.tsx` | `ui-chats-shells.md` | daemon `agents/services/chat-shells.service.ts` |
| Composer chips, model settings, saved setups | `chats/screen/use-thread-chips.tsx`, `chats/model-settings-select.tsx`, `chats/run-config-picker.tsx` | `ui-chats-composer.md` | daemon `agents/adapters/agent-adapter.ts` |
| Pull requests, stage progress | `chats/use-thread-pull-requests.ts`, `chats/stage-progress.ts` | `ui-chats-pull-requests.md` | main `pull-requests.ts` |
| The Changes review | `chats/changes-review-dialog.tsx`, `chats/use-changes-source.ts` | `ui-changes-review.md` | main `git-changes.ts`, `thread-changes.ts` |
| Header, Details, the shelf, the browser pane | `chats/chat-header.tsx`, `chats/thread-inspector.tsx`, `chats/composer-shelf.tsx`, `chats/browser/` | `ui-chats-layout.md` | main `browser/` |
| Two chats side by side | `chats/screen/use-chats-page.tsx`, `chats/chats-split.ts`, `chats/split-pane.ts`, `chats/split-room.ts` (`chats/split-view.acceptance.spec.tsx`) | `ui-chats.md`, `ui-chats-layout.md` | |
| The manager, the Inbox, cards about other threads | `command-center/inbox-host.tsx`, `command-center/manager-pane.tsx` | `ui-command-center.md` | daemon `command-center/` |
| The main menu, sections, phone tabs, addresses | `components/main-menu.tsx`, `components/nav-menu.tsx`, `components/nav-rail.tsx`, `components/use-main-menu.ts`, `components/section-tabs.tsx`, `routing.ts`, `app/shell-pages.tsx`, `app/use-way-around.tsx`, `app/use-shell-actions.tsx` | `ui-shell.md` | |
| Chat list, unread, notifications | `chats/screen/use-chat-sections.tsx`, `chats/chat-list-item.tsx`, `chats/chat-list-menu.tsx`, `chats/waiting.ts`, `notifications/run-notifications.ts` | `ui-chat-list.md` | main `notifications/` |
| Agents page, import and export | `agents/agents-page.tsx` | `ui-teams.md`, `agents-library.md` | daemon `agent-library/` |
| Teams page | `teams/screen/open-team-page.tsx`, `teams/screen/use-team-saving.tsx`, `teams/team-page.tsx`, `teams/team-file.ts` | `ui-teams.md` | daemon `teams/` |
| Settings pages | `settings/Settings.tsx` | `ui-settings.md` | main `settings.ts` |
| The Knowledge page | `knowledge/Knowledge.tsx` | `ui-knowledge.md` | daemon `knowledge/` |
| Usage | `stats/Stats.tsx` | `ui-usage.md` | daemon `stats/` |
| Projects and the board | `projects/project-detail.tsx`, `tasks/use-board.ts` | `ui-tasks-board.md`, `daemon-projects-tasks.md` | daemon `projects/`, `tasks/` |
| Menus, popovers, dialogs, sheets | `components/ui/menu.tsx`, `components/ui/popover.tsx`, `components/ui/dialog.tsx` | `renderer-overlay-primitives.md` | |
| A component's story | `components/ui/button.stories.tsx` | `renderer-stories.md` | |

## Electron main

Base: `apps/ui/src/main/`. Guide: `apps/ui/src/main/AGENTS.md`.

<!-- prettier-ignore -->
| Task | Open first | Rule | Crosses into |
| --- | --- | --- | --- |
| A new IPC channel | `ipc-registry.ts`, `ipc-schemas.ts`, `../shared/contracts.ts` | the guide | `../preload/index.ts` |
| Daemon start, replacement, crash recovery | `daemon-supervisor.ts`, `daemon-pidfile.ts` | `main-daemon.md` | `apps/daemon/src/main.ts` |
| Phone pairing, the LAN gateway, the tunnel, any new outbound call | `remote/gateway.ts`, `network-lockdown.ts` | `lan-gateway.md`; an outbound call: `network-constraints.md` | ui `remote/` |
| Task worktrees, starts nobody pressed | `worktree-service.ts`, `task-run-start.ts` | `main-worktrees.md` | daemon `tasks/utils/task-worktree.ts` (its twin) |
| Work with no window open: autopilot, schedules, merges, followed pull requests, clearing copies | `background-work.ts` | the guide → _Git_ | made by `main/index.ts` and `server/serve.ts` |
| Machines of the user's own: the line, the key, the connection | `machines/machines.service.ts`, `machines/machine-provider.ts`, `machines/own-server/own-server.provider.ts` | `network-constraints.md` item 13, `main-machines.md` | server `server/connect/`; daemon `machine-keys/`; ui `settings/machines.tsx`, `settings/add-machine-dialog.tsx`; `scripts/remote-stand/` (`line-flow.mjs`, `flow.mjs` and `chat-flow.mjs` run the whole way) |
| A chat of this Mac on such a machine: its code there and back, git asked there | `machine-code/code-door.ts`, `machine-code/code-send.ts`, `machine-code/code-bring.ts`, `machine-chats/chat-place.ts`, `machines/machine-bridge.ts`, `repository-source.ts` | `machine-chats.md` | daemon `machine-chats/services/machine-code.service.ts`; ui `folder-host.ts`, `chats/bring-code.tsx`, `chats/machine-files-question.tsx`, `chats/machine-places.ts`, `chats/use-new-chat-place.ts`; `scripts/remote-stand/chat-flow.mjs` |
| Geniro without a window on Linux: service, pairing over SSH, archive | `apps/ui/src/server/`, `remote/gateway.ts` | `headless-server.md` | `scripts/remote-stand/board-flow.mjs` (its board, whole); `scripts/install.sh`, `scripts/server-install.mjs`, `scripts/build-server.mjs`, `scripts/server/`, `apps/ui/scripts/host-text.ts`; daemon `agents/utils/keychain-store.ts` |
| Chats by access key: the gate, the keys, the Mac's own port | `remote/api-gate.ts`, `remote/access-keys.ts`, `remote/local-api.ts` | `lan-gateway.md` → _Programs with an access key_ | daemon `external-api/`; ui `settings/access-keys.tsx`; `packages/client/` |
| Git reads | `git-changes.ts`, `git-safe-config.ts` | the guide → _Security_, _Git_ | |
| Pull request states, following, merging | `pull-requests.ts`, `pull-request-merge.ts` | `main-pull-requests.md` | daemon `pull-requests/` |
| The in-app browser | `browser/browser-agent.ts` | `main-browser.md` | daemon `browser/` |
| App updates | `updater.ts`, `update-service.ts` | `main-updates.md` | |
| A settings key | `settings.ts`, `settings-migrations.ts` | `settings-keys.md` | `../shared/contracts.ts` |

## Daemon

Base: `apps/daemon/src/v1/`. Every file here also follows `daemon-module-structure.md` (layout, wire contract, entities, queries).

<!-- prettier-ignore -->
| Task | Open first | Rule | Crosses into |
| --- | --- | --- | --- |
| Team calls: the broker, pools, a call rebuilt after a daemon restart | `teams/services/call-broker.service.ts`; the rebuild is `agents/utils/call-seed.ts` (`agents/utils/call-seed.spec.ts`, and `teams/services/call-broker.service.spec.ts` for the result given once) | `daemon-team-calls.md` | ui `chats/call-block.tsx` |
| Saved agents, a team's file, inheritance, who an id means in a project, calls from a chat | `agent-library/services/agent-library-store.service.ts`, `teams/services/team-store.service.ts`, `teams/services/team-overlay.service.ts`, `teams/services/agent-calls.service.ts` | `agents-library.md` | ui `teams/team-file.ts` |
| Team passes, an interrupted run continued after a daemon restart, the run's team copy | `teams/services/team-executor.service.ts`, `teams/services/restart-continuation.service.ts`, `teams/services/restart-continuation.service.spec.ts`, `agents/utils/run-restart-continuation.ts`, `teams/services/run-team.service.ts` | `daemon-teams-passes.md` | ui `teams/Teams.tsx` |
| Agent turns, follow-ups, off-turn work, sub-agent recovery | `agents/services/chat.service.ts`, `agents/services/subagent-recovery.service.ts` | `daemon-agent-turns.md` | ui `chats/use-chat-run.ts` |
| Runs, items, runtime columns | `agents/dao/run.dao.ts`, `agents/dao/item.dao.ts` | `daemon-run-state.md` | ui `chats/use-run-state.ts` |
| Processes, kills, idle reap, teardown | `agents/services/run-teardown.service.ts`, `agents/services/run-process-sweep.service.ts` | `daemon-run-processes.md`; a project's GitHub account and commit marking `daemon-github-account.md` | |
| What a turn's instructions hold | `agents/utils/agent-instructions.ts` | `daemon-agent-instructions.md` | |
| A CLI's adapter | `agents/adapters/agent-adapter.ts` | `agent-adapters.md`, `daemon-agents-adapters.md`; per CLI `claude-adapter.md`, `codex-adapter.md`, `daemon-cursor-acp.md`, `daemon-grok.md` | ui reads `GET /v1/capabilities` |
| Compaction, plan limits, a CLI's MCP config | `agents/utils/auto-compact.ts`, `agents/utils/plan-limits-ledger.ts`, `agents/services/agent-mcp.service.ts` | `daemon-auto-compaction.md`, `daemon-plan-limits.md`, `daemon-mcp-config.md` | |
| Questions and approvals | `agents/utils/standing-questions.ts`, `agents/services/approval-registry.ts` | `daemon-question-cards.md` | ui `chats/approval-card.tsx` |
| A chat that runs on the user's server: starts, the copy, which requests go there | `machine-chats/services/machine-chats.interceptor.ts`, `machine-chats/services/machine-copies.service.ts`, `machine-chats/utils/chat-routes.ts`, `machine-chats/services/machine-own-chats.service.ts`, `main.machine-chats.boot.spec.ts` | `machine-chats.md` | main `machine-chats/`; ui `chats/machine-places.ts` |
| What an agent on the user's server asks of the Mac: board, threads, saved chats and agents, browser | `machines/services/home-asks.service.ts`, `mcp/tools/home-gate.ts`, `mcp/services/home-tools.service.ts`, `teams/services/callable-agents.service.ts`, `machine-chats/services/home-door.service.ts` | `machine-chats.md` → _What its agent asks of this Mac_ | `browser/services/browser-bridge.service.ts`, `teams/services/thread-delivery.service.ts`, `tasks/services/task-board-tool.service.ts`; `main.machine-chats.boot.spec.ts` |
| Setting up the user's server: agent apps, git name, clock, sign-ins | `machine-setup/services/machine-setup.service.ts`, `machines/adapters/machine-login.ts`, `agents/adapters/<cli>/<cli>-machine-login.ts`, `machine-setup/adapters/github-login.ts` | `machine-chats.md` → _Setting a machine up_, `storage-split.md` | main `machines/own-git-identity.ts`; server `server/git-identity.ts`; ui `settings/machine-setup-window.tsx`, `settings/machine-setup/`, `use-machine-setups.ts`; `scripts/remote-stand/setup-flow.mjs` |
| What the user's server shares with the Mac: memory, knowledge, the CLIs' own files, MCP servers | `machine-sync/services/machine-sync.service.ts`, `machines/adapters/synced-part.ts`, `machine-sync/parts/`, `agents/adapters/own-files.ts`, `mcp-registry/services/mcp-travel.service.ts` | `machine-sync.md` | server `server/connect/joining.ts` (what a removed Mac takes along); ui `settings/machine-setup/own-steps.tsx`; `main.machine-chats.boot.spec.ts`; `scripts/remote-stand/share-flow.mjs` |
| A tool agents call, code mode | `mcp/tools/base-mcp-tool.ts`, `mcp/services/mcp-server.service.ts`, `mcp/code-mode/` | `mcp-tools.md`, code mode `mcp-code-mode.md`, then by tool: `daemon-artifacts.md` (show_artifact), `daemon-host-tools-render.md` (the other show_*, propose_plan), `-browser`, `-team-proposal`, `-actions` (buttons), `-threads` (command center, wakes), `-outcomes` (goals, notes, timeline), `-stages`, `-monitors` | ui `chats/` |
| Pull requests a thread opened, task lists | `agents/services/pull-request-capture.service.ts` | `daemon-pull-requests.md` | ui `chats/use-thread-pull-requests.ts` |
| Following a thread's pull requests: failed and passed checks and conflicts sent to its agent | `pull-requests/services/pull-request-follow.service.ts`, `agents/services/pull-request-news.service.ts`, `main.pull-requests.boot.spec.ts` | `daemon-pull-requests.md` → _Following_ | main `pull-request-follow-watcher.ts`; ui `chats/pull-request-line.ts` |
| A merge pressed in Geniro, written into its thread | `pull-requests/services/pull-request-follow.service.ts` (`merged`) | `daemon-pull-requests.md` → _Following_ | main `pull-request-merge.ts`; ui `chats/use-pull-request-merge.tsx`, `chats/merge-pull-request-dialog.tsx` |
| Projects, the board, the autopilot | `projects/services/projects.service.ts`, `projects/services/project-queue.service.ts`, `tasks/services/` | `daemon-projects-tasks.md` | main `autopilot-conductor.ts` |
| Epics: a plan, its approval, the check of the whole | `tasks/services/epics.service.ts`, `tasks/utils/epic-phase.ts`, `tasks/utils/epic-brief.ts` | `daemon-epics.md` | daemon `mcp/tools/plan-epic/`, `mcp/tools/report-epic-check/`; main `task-run-start.ts` |
| Tasks from Linear and Jira: taking, refreshing, what an agent may write there | `task-trackers/services/task-trackers.service.ts`, `task-trackers/trackers/`, `mcp-registry/services/mcp-tracker-reads.service.ts`, `tasks/utils/task-tracker.ts` | `daemon-task-trackers.md`, `network-constraints.md` item 10 | ui `tasks/take-tasks-dialog.tsx` with `take-tasks-list.tsx` and `take-tasks-reader.tsx`, `tasks/use-tracker-cards.ts`, `tasks/tracker-line.tsx`, `settings/issue-trackers.tsx` (connecting); `scripts/stand/fake-tracker.mjs` |
| Scheduled tasks | `schedules/` | `daemon-schedules.md` | ui `scheduled/`, a tab of `tasks/Tasks.tsx`; main `schedule-conductor.ts` |
| Slack, chats started by a message | `triggers/services/trigger-chats.service.ts`, `trigger-replies.service.ts`, `trigger-senders.service.ts`, `slack/services/slack-connection.service.ts`, `slack-setup.service.ts`, `slack-company.service.ts` | `triggers-slack.md`, connecting it `slack-setup.md`, `network-constraints.md` item 12 | ui `settings/integrations.tsx`, `slack/slack-connect.tsx`, `slack/slack-join.tsx`, `slack/slack-colleagues.tsx`, `teams/team-triggers.tsx`, `teams/trigger-editor.tsx`; main `trigger-conductor.ts`, `fire-start.ts` |
| Dictation | `speech/` | `daemon-speech.md`, `ui-dictation.md` | ui `dictation/`, `chats/message-composer.tsx`, `settings/voice.tsx`; main `speech-model/`, `microphone-access.ts` |
| Memory, knowledge, lessons, search by meaning | `memory/`, `knowledge/`, `lessons/`, `embeddings/` | `daemon-memory.md`, `daemon-knowledge.md`, `daemon-lessons.md`, `daemon-embeddings.md` | ui `settings/` |
| Suggested replies: the user's likely next message | `suggested-replies/`, `agents/services/thread-excerpt.service.ts` | `daemon-suggested-replies.md` | ui `chats/use-suggested-reply.ts`, `chats/suggested-reply.tsx`, `settings/suggested-replies-settings.tsx`, `settings/suggested-replies-rows.tsx`, `onboarding/tour-scenes/chats.tsx`; main `suggested-replies-config-push.ts` |
| Thread, team and system analysis | `system-analysis/`, `mcp/tools/read-analyzed-thread/` | `daemon-thread-analysis.md` | ui `components/recommendations-card.tsx` |
| Usage (Settings → Usage) and its figures | `stats/` | `daemon-stats.md` | ui `stats/` |
| Geniro's MCP registry, its gateway and sign-in | `mcp-registry/` | `mcp-registry.md`, the page `mcp-pages.md`, `npx` and other runners `mcp-package-runners.md` | ui `mcp/` (the page), `settings/mcp-*`, `settings/use-*mcp*` |
| GitHub and GitLab logins, their sign-in, `gh` and `glab` installs | `code-accounts/` | `code-accounts.md`, `network-constraints.md` items 1 and 5 | ui `code-accounts/`, `settings/integrations.tsx`, `settings/code-accounts.tsx`, `tasks/run-task-sign-in.tsx`; main `project-code.ts` |
| Share links | `shares/` | `shares.md` | |
| Plugins that run by themselves: schedule, agent step, message to the manager, saved values | `plugins/services/plugin-schedule.service.ts`, `plugin-button-run.service.ts`, `plugin-steps.service.ts`, `plugin-messages.service.ts`, `plugin-items.service.ts` | `plugins-checks.md`, `network-constraints.md` items 9 and 10 | `agents/adapters/` (`runStep`), `mcp-registry/services/mcp-gateway.service.ts`; ui `chats/plugin-message-card.tsx`, `chats/plugin-schedule.tsx`, `chats/plugin-steps.tsx`, `notifications/use-plugin-notifications.ts`; main `schedule-conductor.ts` |
| Custom plugins: the folder, its page and network, approval | `plugins/services/plugin-store.service.ts`, `plugins/utils/plugin-page-html.ts`, `plugins/services/plugin-runner.service.ts` | `plugins.md`, in the renderer `ui-plugins.md`, `network-constraints.md` item 11 | ui `chats/use-plugin-runs.ts`, `chats/plugin-body.tsx`, `chats/plugin-strip.tsx`, `project-plugins/` (every project's plugins, in the manager's chat); main `plugin-site-admission.ts`, `browser/egress-proxy.ts` |
| Where new data is stored | `../db/`, `migrations/` | `storage-split.md`, `daemon-migrations.md` | `pnpm generate:api` |
| Settings → Storage, sweeps, compaction | `storage/services/storage.service.ts` | `daemon-storage.md` | main `app-storage.ts` |
| Sign-in, handoff to the terminal, imported conversations | `auth/`, `handoff/`, `agents/services/account-sign-ins.service.ts` | `daemon-sign-in.md` | ui `use-cli-login.ts` |
| Seeders for a stand | `../db/seeders/` | `daemon-seeding.md` | `scripts/stand/` |

## Repository

<!-- prettier-ignore -->
| Task | Open first | Read |
| --- | --- | --- |
| Writing or deleting a test | the file's own spec | `testing.md` |
| Cached checks, linters, upgrades, `full-check` timing | `turbo.json`, `apps/ui/turbo.json`, `scripts/__tests__/turbo-inputs.test.mjs` | `build-tooling.md`, `scripts/perf/README.md` |
| A changelog fragment, a release note, a release | `changelog/unreleased/`, `scripts/release/` | `changelog.md` |
| Packaging, signing, the DMG | `scripts/build-mac.mjs` | `packaging-config.md` |
| A local stand, seeds, screenshots | `scripts/stand/boot.mjs` | `scripts/stand/README.md` |
| A rule or a guide, the rules' copies for Cursor | `scripts/sync-agent-rules.mjs` | `AGENTS.md` → Repository rules |
| A redesigned screen's reference | `docs/redesign/README.md` | `renderer-design-system.md` |
| The `geniro` command, the JavaScript package, the promise of the HTTP | `packages/client/src/client.ts`, `packages/client/src/cli/`, `packages/client/openapi.json` | `packages/client/README.md`; the promise is held by daemon `external-api/external-api.promise.spec.ts`, the three ways by `scripts/__tests__/server-flow.test.mjs`, the command over real SSH by `scripts/remote-stand/program-flow.mjs` |
| Vendored packages | `packages/` | `vendored-packages.md` |