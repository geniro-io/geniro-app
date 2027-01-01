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
- **Pasted images → `attachments/<runId>/`.** Only `{id, mediaType}` rides the item payload: never put blobs in the DB. Pictures an agent got for the run are stored there too.
- **Files uploaded from a phone → `chat-uploads/<uuid>/<name>`**, collected by the teardown of the run whose user messages name them.
- **Member pictures → `avatars/`**: one is removed only once no library file, backup, run snapshot or standing team card names it.
- **Published artifacts → `artifacts/<runId>/<artifactId>/`**, dropped with the run; the `show_artifact` row carries only the descriptor.
  - Every version is kept, because each transcript row opens the version it announced.
  - Local pictures and media are copied in only from `/tmp`, the system temp dir or the run's folder and only as their bytes read.
- **In-app browser jars → `Partitions/geniro-browser-<runId>/`** (one per chat; user decision: plaintext on disk, like Cursor). A cookie value an agent sets is never written to SQLite, settings.json, the debug log or a transcript row: `event-to-item` masks it before the row is persisted and registers it with the redactor. A launch removes the folder of every chat the daemon answers 404 for, before any browser session is created.
- **Search by meaning → `models/`** (Electron main's) **and `embeddings.db`** (derived, opened only by the embedding child, never through MikroORM: `daemon-embeddings.md`).
- **Dictation → `speech-models/`** (Electron main's). Apart from `models/`, whose whole folder goes with the search model. A recording is held in memory only, the window's, the daemon's and the speech child's: never written to disk, logged or kept once its words are in the draft (`daemon-speech.md`).
- **Configurations geniro made → `agent-configs/<cli>/<slug>/`**: the CLI keeps that account's login in it. Removing the configuration leaves the folder, as it does one the user picked.
- **GitHub accounts → `code-accounts/`**, names only, never a token (`daemon-github-account.md`).
- **The practice's sample folder → `practice/shop-website/`**: removed only by Remove sample items, never while a thread works there or a project is set on it.
- **Access keys → `access-keys.json`** (0600): each key's name, right, last use and SHA-256, and the port its Mac's listener keeps. Never the key, which is shown once. A run remembers the key that started it (`runs.started_by`: id, name, the first request's digest) after the key is revoked.
- **Task worktrees → `worktrees/<taskId>/`**, a schedule's or a message's → `worktrees/sched-<fireId>/`, on a server a chat's of the user's Mac → `worktrees/chat-<runId>/`, registry `worktrees.json`, whose `kept` says why a finished card's copy is still there. Every git call belongs to Electron main (`main-worktrees.md`).
- **`homes/<geniro id>.db`** on a server: the memory and knowledge of one Mac, with the tables of `geniro.db`, and the marks of what that Mac gave. It goes with the Mac (`machine-sync.md`). The Mac's MCP servers stand beside the server's own, in `mcp-servers/projects/mac-<geniro id>/` and under the Mac's project ids, their keys in `secrets.json`.
- **`cli-files/`** on a server: which files, settings and plugins of the CLIs were laid there and for which Mac (`ledger.json`), and in `aside/` what stood there before.
- **`machine-code/`**: code of chats on its way to or from another machine (`main/machine-code/`). A folder of a start or a bringing goes with it. `<run id>.git` on a Mac remembers what of a chat was brought into the user's folder, so it can be taken out again, and goes when the chat is deleted. No file of settings or keys stands there longer than its start.
- **`server.lock`** in the data folder of a Geniro without a window: an empty SQLite file held open so that one process has the folder (`headless-server.md`). Never deleted, never a sign that one runs.
- **Windows of the user's own machines**: the Chromium partition `machine-<id>` holds that server's page data and the session it was given over SSH; both go when the machine is removed. Main and the daemon hold that session in memory too, never on disk. The machine itself is an entry of `settings.json` with no secret in it: at most the name of its key and the server's public host key. The key is in the Keychain (service `geniro.machine`), made by the daemon, which alone reads it and lends it through an `ssh-agent` it starts for one connection and ends within 90 s. No route answers the key, and only main may ask for the agent (`MainOnlyGuard`: a second token in `daemon.json`, never handed to a window). It goes when the machine is removed.
- **Sign-ins for the user's machines** (`machines/adapters/machine-login.ts`): what this Mac gives is one Keychain item per sign-in, service `geniro.login` — Claude's token for a year, for Codex the registration without a token, for GitHub the token of the sign-in made for the servers (user decision; it stays when the last server goes, so a later one asks for no code), and for GitLab a list of what was made in the user's account, by machine, host, number, name and hash, never a token. The logins `gh` and `glab` of this Mac work by are never read for a machine. `gh` has no way to sign in without writing the token down: for the moment between its sign-in and our reading it, GitHub's stands in a 0600 file under `sign-in-for-servers/`, deleted whatever came of it and again at each launch. What a machine was given is service `geniro.held-login` there. Two services, so a Mac never works by what it gives. What is given to a server for `gh` or `glab` is kept by that program there, in its own 0600 file, and geniro keeps its hash alone. Codex's session belongs to one machine, which renews it; a copy of it would end both. No route answers a sign-in, a Mac takes none, and the `codex` helper reads `secrets.json` itself. They are erased there when its last Mac is removed.
- **`unended-sign-ins.json`** there too: the sign-ins erased on a server whose vendor did not confirm the end, by id and time, never a token or an account. An entry goes with `geniro devices done`, or when that sign-in is taken anew.
- **`owner-clock.json`** in the data folder of a Geniro without a window: the time zone and language of its owner, given to the daemon's own clock and to every child.
- **`unfinished-machines.json`**: names of the SSH keys handed to a server that no machine of the list came of yet, with the server's address and a hash of the line, never its secret (`main/machines/own-server/unfinished-joins.ts`). An entry goes with its key.
- **`machine-sign-ins.json`**: for each machine of the user's own, which agents were signed in there and which of them the user left out since, never a secret (`machine-setup/services/seen-sign-ins.service.ts`). A machine's entry goes with it.
- **Debug log → `logs/`**, 0600. Redaction is by registration, never by pattern: register a new credential at its mint site, before it can be logged (`v1/diagnostics/utils/redact.ts`). The `agent-stdio` channel records the user's raw CLI conversation, so it stays off unless switched on.
  - **UI freezes → `logs/ui-freezes.jsonl`**: sizes, screen names, request paths without query or ids, and timings, never a title or any text.
  - `logs/update.log` and `updates/` are the app updater's, never with a secret.
- **Settings → Storage**: every delete is a press with a confirm; chats go only through the archive sweep's teardown.

## Outside the data folder

- **MCP config → each CLI's own config files**, one of three exceptions to "geniro writes only its own files" (the others: an ARCHIVED run's own CLI session transcripts are deleted with it; on a server the user's rules, skills and settings of their CLIs are laid into those CLIs' folders, `machine-sync.md`). Written only on the user's press, through each CLI's own mechanism and lock (`daemon-mcp-config.md` → MCP config writes).
- **`~/.ssh/authorized_keys` of a server**: Geniro without a window writes its own lines there, marked `geniro-once` and `geniro-mac:<id>`, and leaves every other as it is (`server/connect/authorized-keys.ts`).
- **The `geniro` command's login**: the address and the access key the user pasted, in the Keychain item `geniro.cli` on a Mac, in `~/.config/geniro/credentials.json` (0600) on Linux. The command writes it itself and `geniro logout` removes it.
- **Secrets → the Keychain only**: share keys, one item per MCP registry server, the two tokens of the user's Slack app and, for as long as it is needed, the key a company's Slack app gave for one bot, one key per server added by a line, the sign-ins for those servers and the command's login. The browser jars above are the one kind kept outside it on a Mac. A Geniro without a window uses no Keychain, on whatever system: there the same items are `secrets.json` (0600) in the data folder, behind the same `KeychainStore`, and a token the user puts there by hand is a line of `~/.config/geniro/server.env` (0600), which Geniro never writes, refuses to start on while others may read it. Neither that file, the data folder, the command's login nor what `gh` and `glab` keep there is ever served through a file, diff or changes read (`isGeniroCredentialFile`, `keyFilesOf`).
  - Accepted exception: an agent's `show_artifact(share: true)` receipt, or its wake after a sign-in wait, carries the whole link, so the key is also in that agent's transcript, the CLI's session file and the provider's copy. `shares_changed` and the sign-in notification never carry it.

## SQLite (`geniro.db`): runtime and history only

- **Persist, then emit** (root `AGENTS.md` → _Constraints_): clients replay through an `afterSeq` cursor, so nothing is emitted before it is durable.
- Archive uses its own `archivedAt` column, never `deletedAt`: the `softDelete` filter is global and default-on, so an archived row would vanish from the read that unarchives it.
- Review comments never reach git or GitHub.

- **A chat on a machine of the user's own** is there whole and here as a copy: its rows, side tables and files (up to 50 MB), with what the machine last said of it in `runs.remote_state`, which holds no secret. It goes with the run as any chat's do, and outlives the machine (`machine-chats.md`).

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
