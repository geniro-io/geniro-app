---
description: Where each kind of data lives (YAML, settings.json, the Keychain, SQLite, userData folders) and what outlives a run's teardown
paths:
  - "apps/daemon/src/db/mikro-orm.config*"
  - "apps/daemon/src/db/*-text-index*"
  - "apps/daemon/src/v1/**/dao/**"
  - "apps/daemon/src/v1/**/entity/**"
  - "apps/daemon/src/v1/**/*teardown*"
  - "apps/daemon/src/v1/**/*keychain*"
  - "apps/daemon/src/v1/**/*store.service*"
  - "apps/daemon/src/utils/approved-file-store*"
  - "apps/daemon/src/v1/diagnostics/**"
  - "apps/daemon/src/v1/migrations/**"
  - "apps/daemon/src/v1/storage/**"
  - "apps/ui/src/main/app-storage*"
  - "apps/ui/src/main/config-profile-dir*"
  - "apps/ui/src/main/practice-folder*"
  - "apps/daemon/src/v1/teams/utils/team-backup*"
  - "apps/daemon/src/v1/agents/utils/event-to-item*"
  - "apps/daemon/src/**/*.store*"
  - "apps/ui/src/main/browser/browser-sessions*"
  - "apps/ui/src/main/browser/browser-service*"
  - "apps/ui/src/main/search-model/**"
  - "apps/daemon/src/v1/embeddings/worker/**"
  - "packages/mikroorm/src/base.entity*"
  - "apps/ui/src/main/update-log*"
  - "apps/ui/src/main/update-record*"
  - "apps/daemon/src/v1/agents/services/*-store*"
  - "apps/daemon/src/v1/agents/utils/artifact-*-policy*"
---
# Storage split

A new kind of data goes to the home its kind has here, and says whether a run's teardown takes it.

## Files under `<userData>`

- **Agent and team definitions → YAML, never SQLite** (`agents/<id>.agent.yaml`, `teams/<slug>.team.yaml`).
  - Backups → `teams/.backups/` (`agents/.backups/` is the same), written before anything but the user's own save replaces a file. Deleting a team MOVES its file there in one rename (`moveTeamToBackups`): never a copy then a delete, and a file that cannot be moved is not deleted. A delete finds the file by the name the library lists, never by a path built from the request.
  - `teams/overlays/` is what migration 0009 read: nothing writes or applies it, and it is never deleted.
- **Plugins → `plugins/<slug>/`**, with the approved copy, backups and what a waiting card holds beside it. Never SQLite or settings.json (`plugins.md`).
- **The MCP registry → `mcp-servers/`**, YAML files with their approved copies, never SQLite or settings.json (`mcp-registry.md`). A value marked `{secret: true}` and every OAuth token live in the server's Keychain item, never the file. A project's folder and Keychain items go when the project is deleted. `account-connections.json` and `connection-memory.json` beside them keep names alone, never an address, header, env value or anything derived from one. `mcp-server-lists.json` (0600) caches what each server last listed, never a key, header, env value or token.
- **Settings → `settings.json`**: `settings-keys.md`. `archiveRetentionDays` and `sharing.autoRevokeAfterDays` default to `null` because each arms a sweep that destroys something.
- **Pasted images → `attachments/<runId>/`.** Only `{id, mediaType}`, and for an element picked in the in-app browser what was read of it (`element`), rides the item payload: never put blobs in the DB. Pictures an agent got for the run are stored there too.
- **Files uploaded from a phone → `chat-uploads/<uuid>/<name>`**, collected by the teardown of the run whose user messages name them.
- **Member pictures → `avatars/`**: one is removed only once no library file, backup, run snapshot or standing team card names it.
- **Published artifacts → `artifacts/<runId>/<artifactId>/`**, dropped with the run; the `show_artifact` row carries only the descriptor.
  - Every version is kept, because each transcript row opens the version it announced.
  - Local pictures and media are copied in only from `/tmp`, the system temp dir or the run's folder and only as their bytes read.
- **In-app browser jars → `Partitions/geniro-browser-<runId>/`** (one per chat; user decision: plaintext on disk, like Cursor). A cookie value an agent sets is never written to SQLite, settings.json, the debug log or a transcript row: `event-to-item` masks it before the row is persisted and registers it with the redactor. A launch removes the folder of every chat the daemon answers 404 for, before any browser session is created.
- **In-app browser tabs → `browser-tabs/<runId>.json`** (0600 in a 0700 folder): each tab's whole address but for a user name and password in it, its title, name, colour and width. An address can hold a key, so it goes nowhere else: never SQLite, settings.json or a log. Gone with the jar when the chat is archived or deleted, and swept at launch the same way.
- **Search by meaning → `models/`** (Electron main's) **and `embeddings.db`** (derived, opened only by the embedding child, never through MikroORM: `daemon-embeddings.md`).
- **Dictation → `speech-models/`** (Electron main's). Apart from `models/`, whose whole folder goes with the search model. A recording is held in memory only, the window's, the daemon's and the speech child's: never written to disk, logged or kept once its words are in the draft (`daemon-speech.md`).
- **Configurations geniro made → `agent-configs/<cli>/<slug>/`**: the CLI keeps that account's login in it. Removing the configuration leaves the folder, as it does one the user picked.
- **GitHub accounts → `code-accounts/`**, names only, never a token (`daemon-github-account.md`).
- **The practice's sample folder → `practice/shop-website/`**: removed only by Remove sample items, never while a thread works there or a project is set on it.
- **Task worktrees → `worktrees/<taskId>/`**, a schedule's or a message's → `worktrees/sched-<fireId>/`, registry `worktrees.json`. Every git call belongs to Electron main (`main-worktrees.md`).
- **Debug log → `logs/`**, 0600. Redaction is by registration, never by pattern: register a new credential at its mint site, before it can be logged (`v1/diagnostics/utils/redact.ts`). The `agent-stdio` channel records the user's raw CLI conversation, so it stays off unless switched on.
  - **UI freezes → `logs/ui-freezes.jsonl`**: sizes, screen names, request paths without query or ids, and timings, never a title or any text.
  - `logs/update.log` and `updates/` are the app updater's, never with a secret.
- **Settings → Storage**: every delete is a press with a confirm; chats go only through the archive sweep's teardown.

## Outside the data folder

- **MCP config → each CLI's own config files**, one of two exceptions to "geniro writes only its own files" (the other: an ARCHIVED run's own CLI session transcripts are deleted with it). Written only on the user's press, through each CLI's own mechanism and lock (`daemon-mcp-config.md` → MCP config writes).
- **Secrets → the Keychain only**: share keys, one item per MCP registry server, the two tokens of the user's Slack app and, for as long as it is needed, the key a company's Slack app gave for one bot. The browser jars above are the one kind kept outside it.
  - Accepted exception: an agent's `show_artifact(share: true)` receipt, or its wake after a sign-in wait, carries the whole link, so the key is also in that agent's transcript, the CLI's session file and the provider's copy. `shares_changed` and the sign-in notification never carry it.

## SQLite (`geniro.db`): runtime and history only

- **Persist, then emit** (root `AGENTS.md` → _Constraints_): clients replay through an `afterSeq` cursor, so nothing is emitted before it is durable.
- Archive uses its own `archivedAt` column, never `deletedAt`: the `softDelete` filter is global and default-on, so an archived row would vanish from the read that unarchives it.
- Review comments never reach git or GitHub.

**Kept when a run is torn down**, because a figure, a team or a later analysis reads them after the chat is gone:

- usage: `usage_events` (append-only, agent/model/folder denormalized at write time), `usage_activity`, `line_baselines`, `usage_counters`, `usage_subjects`, `usage_counter_backfill`, `suggested_reply_days` (counts only, no run and no text), and `tool_call_events`, the one ledger pruned (when: `daemon-stats.md` → _Usage counters_)
- teams: `team_versions`, `team_change_log`, `team_recommendations`, `member_commits`, `member_assessments`, `run_goals`
- what agents learned or said: `memories`, `memory_usage_days`, `memory_usage_backfill`, `memory_review_findings`, `memory_marks`, `lesson_proposals`, `knowledge_documents`, `knowledge_revisions`, `knowledge_addresses` (the old place and handle a moved or renamed document left, gone with that document), `project_instruction_changes`, `agent_flags` (its text masked with `redactSecrets`, its thread's kind, title, team and project stamped at write time)
- `artifact_shares`: the row is the only way to revoke a link.
- the board, keyed by a card or its project, never by a run: `tasks`, `label_instructions`, `task_views`, `epic_plans` (every proposal and what became of it) and `epic_checks` (its conditions and answers copied in).
- `schedule_fires`: history, kept after its schedule goes.
- what plugins keep, keyed by one life of a plugin and a project, never by a run: `plugin_installs`, `plugin_records`, `plugin_messages` (their items' words live here alone, never in `items`) and `plugin_places`.

**Dropped with the run**: `items`, `node_state`, `wall_turns`, `goal_checks` (it holds command output and what the user was shown; the goal itself stays in `run_goals`), `ui_surfaces` (never holds an obscured field's value), `review_comments`, `pull_request_follows` (handed to the next thread that opened the same pull request first), `lesson_segments`, `session_context_readings`, `monitor_stop_notes`, `command_center_start_groups` and `command_center_thread_starts` (with the manager's or project's chat that asked, so Start over takes them), `standing_permissions` (with the manager's chat or the thread, whichever goes first), `thread_messages` (after each waiting one's sender is told), and `trigger_threads` with its `trigger_messages` and `trigger_cards`: the conversation in Slack a chat answers in.

**Kept until it ends by itself**: `background_stand_ins`, the account the user put in a held one's place, until the limit resets or the account is signed in.

**Kept until Disconnect**: `slack_connections` (names and ids, never a token), `trigger_owners` and `message_triggers`, whose rows also go with their project. `slack_company_bots` stays past it, until the bot is deleted in Slack and its key given back, and `slack_companies` (one Client ID, which is public) for good.

- A purged memory stays as an empty tombstone, so its handle is never reused. Geniro never writes into any CLI's own memory store. Knowledge documents never leave for a project's repository.

## Daemon inspector

The `daemonInspect` setting (off by default) spawns the daemon with `--inspect=127.0.0.1:47619` (never node's default 9229). The flag goes before the entry script, or node passes it to the daemon.
