import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import type { Item } from '../../runs/entity/item.entity';
import type { ChatShellsWire, OpenShell, ShellKillWire } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { asRecord, asString } from '../utils/json-util';
import { GROUP_KILL_GRACE_MS, killProcessGroup } from '../utils/kill-tree';
import {
  isDelegateCall,
  launchingCallOf,
  shellCommandOf,
} from '../utils/open-shells';
import { persistItemAndEmit } from '../utils/persist-item';
import {
  commandNeedles,
  type CommandReading,
  descendantsOf,
  groupSubtree,
  isGroupAnchored,
  listProcesses,
  pidsRunningCommand,
  type ProcessRow,
  readCommands,
} from '../utils/process-descendants';
import { decodePsText } from '../utils/process-usage';
import { type PlainProcess, scanPlainTable } from '../utils/run-process-scan';
import { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry } from './agent-session.registry';
import { ChatService } from './chat.service';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';
import { RunKindRowsCache } from './run-kind-rows.cache';
import { RunProcessReaper } from './run-process-reaper.service';

/** A Stop's answer for a listed command that nothing on the machine runs. */
const ALREADY_STOPPED =
  'that command had already stopped — the list is now up to date';

/** A Stop's answer when a process runs that command but none is known to be the run's. */
const NOT_CONFIRMED =
  'geniro could not confirm that the process running this command is this chat’s own, so it stopped nothing — ask the agent to stop it';

/** A Stop's answer when the same processes read as this command and as another. */
const READS_ALIKE =
  'another command of this chat reads the same, and geniro cannot tell which processes are whose, so it stopped nothing — ask the agent to stop it';

const TABLE_UNREADABLE = 'could not safely read the process table; try again';

const ENDS_UNLISTED =
  'this Stop would now end a process that was not listed, so nothing was stopped; check the list and press Stop again';

/**
 * What a run still has RUNNING in a terminal, over the whole conversation.
 *
 * The renderer folds the same list from the loaded transcript window, which is
 * the right shape for a list it draws beside the rows it came from — and the
 * wrong shape for the question "what is running", because a command detached
 * before that window has no row there to fold. The run row keeps counting it,
 * so the badge reads `working` while the shelf draws nothing: two correct
 * answers to two different questions, which on screen reads as the app
 * contradicting itself.
 *
 * So this answers the whole-conversation version, on the same reasoning
 * `ChatTimelineService` is a daemon read rather than a client fold: the client
 * cannot fold what it has not loaded.
 *
 * Read-only, on a forked EntityManager — opening a chat must not write.
 */
@Injectable()
export class ChatShellsService {
  private readonly logger = new Logger(ChatShellsService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    /** For the close a killed command owes the transcript — see {@link kill}. */
    private readonly bus: AgentEventBus,
    private readonly seqs: ItemSeqAllocator,
    /**
     * For the run's LIVE shell count — see {@link close}.
     *
     * One way only: `ChatService` knows nothing about this service, so there is
     * no DI cycle. It is injected rather than reached through the bus because
     * the count is in-memory state that service owns, and a second tally kept
     * here is how a badge and a list come to disagree.
     */
    private readonly chats: ChatService,
    /**
     * The run's own CLI processes — the only place a FOREGROUND command is
     * looked for ({@link killForeground}) — and where each command's session
     * recorded it running, which narrows every Stop ({@link recordedScope},
     * {@link stopOwned}).
     */
    private readonly sessions: AgentSessionRegistry,
    private readonly calls: ItemCallIndexService,
    private readonly kindRows: RunKindRowsCache,
    /** Signals only what a fresh reading confirms, each re-checked by start time. */
    private readonly reaper: RunProcessReaper,
    private readonly runDao: RunDao,
  ) {}

  async read(runId: string): Promise<ChatShellsWire> {
    // A delegate's commands are its own: the run's live count still says every
    // detached command is out, while the list is the MAIN thread's.
    //
    // TWIN PARSER: `shellRuns` in apps/ui/src/renderer/chats/shell-activity.ts
    // drops a delegate's rows (`subagentIdOf`) on the same rule.
    const folded = (await this.fold(runId)).filter((row) => !row.delegate);
    const shells: OpenShell[] = folded.map((row) => ({
      id: row.id,
      // A command whose call could not be read is still RUNNING, and saying so
      // with its id beats dropping it — the count on the badge would then
      // outrun the list again, which is the whole defect this answers. It is a
      // DISPLAY fallback and nothing more: {@link kill} reads the fold's own
      // null instead, because an id is not a command and matching one against
      // the process table can only ever hit by accident.
      command: row.command ?? row.id,
      memberId: row.memberId,
      callId: row.callId,
      startedAt: row.startedAt,
    }));
    return { shells };
  }

  /** The open set, with an unreadable command left as the null it really is. */
  private async fold(runId: string): Promise<FoldedShell[]> {
    const em = this.em.fork();
    /**
     * Open commands, keyed by the call that detached them.
     *
     * A `Map` rather than a `Set` so the ROW that opened it is kept — its member
     * and its timestamp are what the list is drawn from, and the close carries
     * neither. Insertion-ordered, so the list reads oldest-first like the
     * transcript it comes from.
     */
    const open = new Map<
      string,
      {
        memberId: string | null;
        callId: string | null;
        startedAt: number;
        workId: string | null;
      }
    >();
    for (const row of await this.kindRows.rowsOf(
      runId,
      ['shell_open', 'shell_info'],
      'fresh',
    )) {
      const payload = asRecord(parse(row.payload));
      const id = asString(payload?.id);
      if (id === null || id === '') {
        continue;
      }
      if (row.kind === 'shell_open') {
        open.set(id, {
          memberId: row.memberId,
          callId: asString(payload?.callId),
          startedAt: row.createdAt.getTime(),
          // The CLI's OWN handle for this command, carried through so the close
          // a kill writes is the same shape every other close has — and so the
          // run's live count, which is keyed by exactly this, can come down
          // with it.
          workId: asString(payload?.workId),
        });
      } else {
        // `shell_info` is the daemon's own close. It is written for every shell
        // still out when the CLI process dies, so a run whose daemon was
        // SIGKILLed has its closes written by the next boot rather than never.
        open.delete(id);
      }
    }
    if (open.size === 0) {
      return [];
    }
    // The WORDS. A lifecycle row names the call and nothing else, so the
    // command is read from the call it decorates (`launchingCallOf`), and
    // read only while a command is open.
    const calls = await this.itemDao.toolCallsByIds(
      runId,
      [...open.keys()],
      em,
    );
    const shells: FoldedShell[] = [];
    for (const [id, row] of open) {
      const call = launchingCallOf(
        { toolCallId: id, memberId: row.memberId, callId: row.callId || null },
        calls,
      );
      shells.push({
        id,
        command: call === undefined ? null : shellCommandOf(call.payload),
        memberId: row.memberId,
        callId: row.callId,
        startedAt: row.startedAt,
        workId: row.workId,
        delegate: call !== undefined && isDelegateCall(call),
      });
    }
    return shells;
  }

  /**
   * Stop one of those commands.
   *
   * ASKED FOR as "i wanna have an ability to kill terminals". Until now the
   * only thing that could stop a detached command was the AGENT calling its own
   * `KillShell`, so a `pnpm dev` left up by a thread the user had finished with
   * ran until they found it in Activity Monitor — and the six this run still
   * held had been up for a day.
   *
   * Only processes known to be this run's are signalled ({@link stopOwned}):
   * the groups the command's session recorded while it lives, else the run's
   * own processes, found by the tag its CLI was spawned with. Its written text
   * alone cannot tell it from a command written alike — the agent's second
   * `pnpm dev` in another folder, or the user's own — so a match elsewhere in
   * the table stops nothing, and the row stays listed with that reason.
   *
   * Explicit pids, each re-confirmed by its start time, SIGTERM and then
   * SIGKILL after {@link GROUP_KILL_GRACE_MS}, through the reaper: the wrapper
   * a CLI puts in front of a command and what the command started are stopped
   * with it.
   *
   * It writes the CLOSE itself. Nothing else will — the row that would have
   * announced it is the CLI's own bracket, and the CLI is gone — so without it
   * the command would go on being listed as running by the very fold that just
   * killed it.
   *
   * A shell whose launching call is still unanswered is the exception: codex's
   * background terminal, still the live CLI's own descendant, is stopped as a
   * foreground command ({@link stopForeground}), and codex writes its end. One
   * found nowhere among the agent's processes is closed here, as already
   * stopped, once the agent no longer reports it running.
   */
  async kill(
    runId: string,
    callId: string,
    listed: readonly number[] | null = null,
  ): Promise<ShellKillWire> {
    const open = await this.openCommands(
      (await this.runDao.getById(runId, this.em.fork())) ?? { id: runId },
    );
    const pressed = open.find((command) => command.id === callId);
    const shell = pressed?.shell ?? null;
    if (pressed === undefined || shell === null) {
      // Not a DETACHED command. The panel also lists a foreground one — a
      // command call the CLI has not answered yet — so that is asked next.
      return this.killForeground(runId, callId, open, listed);
    }
    if (pressed.waited) {
      // A shell whose call the CLI has not answered is still its own child:
      // codex keeps a background terminal's call open until the command exits,
      // and runs it through a shell that execs it, so its written text
      // (`/bin/zsh -lc '…'`) is nowhere in the table for the match below.
      const answer = await this.stopForeground(
        runId,
        callId,
        open,
        await this.callRows(runId, [callId]),
        listed,
      );
      if (answer !== null) {
        return answer;
      }
      if (this.sessions.recordedGroupsOf(runId, callId) !== null) {
        // codex still reports it running, so the match missed it: a program
        // that execs another under a new name (python3's framework launcher)
        // leaves no row reading what the agent wrote. Not its end.
        return {
          killed: false,
          reason:
            'geniro could not tell which of the agent’s processes runs this command — ask the agent to stop it',
        };
      }
      // Nothing of it runs, and the agent no longer reports it running: its
      // close is owed, as a detached command's is.
      await this.close(runId, shell);
      return { killed: false, reason: ALREADY_STOPPED };
    }
    if (shell.command === null) {
      // The list drew this row under its ID, because the call that started it
      // could not be read. An id is not a command, so signalling on one could
      // only ever hit by accident, and what it hit would be someone else's
      // process. Saying so beats both killing the wrong thing and pretending
      // the row is not there.
      return {
        killed: false,
        reason:
          'geniro cannot tell which process this is — the call that started it is no longer readable',
      };
    }
    const command = { id: callId, command: shell.command };
    let pids: number[];
    try {
      pids = await this.stopOwned(runId, command, open, listed);
    } catch (err) {
      if (err instanceof BadRequestException) {
        return { killed: false, reason: err.message };
      }
      throw err;
    }
    if (pids.length > 0) {
      await this.close(runId, shell);
      return { killed: true, reason: null };
    }
    const table = await scanPlainTable();
    if (table === null) {
      return { killed: false, reason: TABLE_UNREADABLE };
    }
    const { mayBeIts, own, alike } = this.apartFromOthers(
      runId,
      command,
      open,
      table,
    );
    if (
      own.length + alike.length > 0 ||
      commandNeedles(shell.command).some(
        (needle) => pidsRunningCommand(mayBeIts, needle).length > 0,
      )
    ) {
      return { killed: false, reason: NOT_CONFIRMED };
    }
    // The transcript says open and the machine says otherwise — a command
    // that died with no one to write its close. Recording it is the useful
    // answer, and it is what takes the row off the list.
    await this.close(runId, shell);
    return { killed: false, reason: ALREADY_STOPPED };
  }

  /**
   * Stops what a detached command runs among the processes known to be this
   * run's: the groups its live session recorded for it, anchored by a recorded
   * member's start time, with everything they started; otherwise the run's own
   * {@link RunProcessReaper.stopCandidates} its text matches. Never a match in
   * the rest of the table: a command written alike there is someone else's.
   */
  private async stopOwned(
    runId: string,
    pressed: NamedCommand,
    open: readonly NamedCommand[],
    listed: readonly number[] | null,
  ): Promise<number[]> {
    const isRecorded =
      (this.sessions.recordedGroupsOf(runId, pressed.id) ?? []).length > 0;
    const table = isRecorded ? await scanPlainTable() : [];
    const rows =
      table === null
        ? null
        : await this.detachedRows(runId, pressed, open, table, () =>
            this.reaper.stopCandidates(runId),
          );
    if (rows === null) {
      throw new BadRequestException(
        'PROCESS_TABLE_UNREADABLE',
        TABLE_UNREADABLE,
      );
    }
    if (rows === 'alike') {
      throw new BadRequestException('STOP_TARGETS_ALIKE', READS_ALIKE);
    }
    if (rows.length === 0) {
      return [];
    }
    if (endsUnlisted(rows, rows, listed)) {
      throw new BadRequestException('STOP_TARGETS_CHANGED', ENDS_UNLISTED);
    }
    return this.reaper.stopConfirmed(runId, rows);
  }

  /**
   * What a detached command runs: the processes its session recorded for it,
   * whatever they read as, or, with none of them left in `table`, the one tree
   * of the run's `candidates` that reads as it. `alike` when any of what would
   * be ended may as well be another command's; null when the candidates are
   * unread.
   */
  private async detachedRows(
    runId: string,
    pressed: NamedCommand,
    open: readonly NamedCommand[],
    table: readonly PlainProcess[],
    candidates: () => Promise<PlainProcess[] | null>,
  ): Promise<PlainProcess[] | 'alike' | null> {
    const recorded = this.recordedRows(runId, pressed.id, table);
    if (recorded !== null) {
      const { mayBeIts, own, alike, shared } = this.apartFromOthers(
        runId,
        pressed,
        open,
        recorded,
        table,
        new Set(recorded.map(({ pid }) => pid)),
      );
      const its = withDescendants(mayBeIts, own);
      const readIn = new Set(
        mayBeIts
          .filter(({ pid }) => own.includes(pid) || alike.includes(pid))
          .map(({ pgid }) => pgid),
      );
      const isUnsure =
        readIn.size > 1 ||
        mayBeIts.some(({ pid }) => shared.has(pid) && !its.has(pid)) ||
        (own.length === 0 && mayBeIts.length < recorded.length);
      return isUnsure ? 'alike' : mayBeIts;
    }
    const rows = await candidates();
    if (rows === null) {
      return null;
    }
    const { mayBeIts, own, alike } = this.apartFromOthers(
      runId,
      pressed,
      open,
      rows,
    );
    if (isAmbiguous(own, alike)) {
      return 'alike';
    }
    const its = withDescendants(mayBeIts, own);
    return mayBeIts.filter(({ pid }) => its.has(pid));
  }

  /**
   * `rows` less what the run's other open commands run: the processes their
   * sessions recorded for them alone, and those that read as theirs. `shared`
   * holds those recorded for `pressed` (`held`) and for another as well; a
   * command whose processes are known apart claims no more by its text.
   */
  private apartFromOthers<T extends ProcessRow>(
    runId: string,
    pressed: NamedCommand,
    open: readonly NamedCommand[],
    rows: readonly T[],
    table: readonly ProcessRow[] = rows,
    held: ReadonlySet<number> = new Set(),
  ): CommandReading & { mayBeIts: T[]; shared: Set<number> } {
    const others = open
      .filter(({ id }) => id !== pressed.id)
      .map(({ id, command }) => ({
        command,
        pids: [...this.recordedPids(runId, id, table)],
      }));
    const recorded = others.flatMap(({ pids }) => pids);
    const theirs = new Set(recorded.filter((pid) => !held.has(pid)));
    const free = rows.filter(({ pid }) => !theirs.has(pid));
    const reading = readCommands(
      free.map((row) => ({ ...row, args: decodePsText(row.args) })),
      [
        pressed.command ?? '',
        ...others
          .filter(
            ({ pids }) =>
              pids.length === 0 || pids.some((pid) => held.has(pid)),
          )
          .map(({ command }) => command ?? ''),
      ],
    );
    const readAsTheirs = reading.othersOf(0);
    return {
      ...reading.of(0),
      mayBeIts: free.filter(({ pid }) => !readAsTheirs.has(pid)),
      shared: new Set(recorded.filter((pid) => held.has(pid))),
    };
  }

  /** The recorded groups' processes with everything they started, or null when none of the groups is still the recorded one. */
  private recordedRows(
    runId: string,
    callId: string,
    table: readonly PlainProcess[],
  ): PlainProcess[] | null {
    const anchored = (
      this.sessions.recordedGroupsOf(runId, callId) ?? []
    ).filter((group) => isGroupAnchored(group, table));
    if (anchored.length === 0) {
      return null;
    }
    const owned = groupSubtree(table, anchored);
    return table.filter((row) => owned.has(row.pid));
  }

  /**
   * Runs `stop`, a Stop of the run's processes by pid, and closes each detached
   * command it ended: one that ran in any of `pids` and of which nothing runs
   * any more. Its CLI may never write that end, and the command would then go
   * on being listed and counted as running. One the CLI closed meanwhile, whose
   * processes cannot be told from another's, or whose end is not certain, stays
   * as it is, and so does every one when `hasStopped` finds the stop ended
   * nothing.
   */
  async closingEnded<T>(
    runId: string,
    pids: readonly number[],
    stop: () => Promise<T>,
    hasStopped: (answer: T) => boolean,
  ): Promise<T> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const hit = ((run && (await this.stopTargets(run, 'fresh'))) ?? []).filter(
      (command) => command.pids.some((pid) => pids.includes(pid)),
    );
    const before = hit.length === 0 ? null : await scanPlainTable();
    const answer = await stop();
    if (run === null || before === null || !hasStopped(answer)) {
      return answer;
    }
    try {
      const ended = await this.endedOf(runId, hit, before);
      for (const { id, shell, waited } of await this.openCommands(run)) {
        if (ended.has(id) && shell !== null && !waited) {
          await this.close(runId, shell);
        }
      }
    } catch (err) {
      this.logger.warn(
        `run ${runId}: stopped its processes, but could not take the commands they ran off the list: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return answer;
  }

  /**
   * Which of `commands` left nothing running since `before`: none of their
   * processes, nothing in the groups these ran in, and no process of the run
   * that appeared meanwhile with no parent left to say whose it is.
   */
  private async endedOf(
    runId: string,
    commands: readonly CommandStopTargets[],
    before: readonly PlainProcess[],
  ): Promise<Set<string>> {
    const [table, candidates] = await Promise.all([
      scanPlainTable(),
      this.reaper.readoutCandidates(runId, 'fresh'),
    ]);
    const known = new Set(before.map(({ pid }) => pid));
    if (
      table === null ||
      candidates === null ||
      candidates.some(({ pid, ppid }) => ppid === 1 && !known.has(pid))
    ) {
      return new Set();
    }
    return new Set(
      commands
        .filter((command) => {
          const groups = new Set(
            before
              .filter(({ pid }) => command.pids.includes(pid))
              .map(({ pgid }) => pgid),
          );
          return !table.some(
            ({ pid, pgid }) => command.pids.includes(pid) || groups.has(pgid),
          );
        })
        .map(({ callId }) => callId),
    );
  }

  /**
   * What a Stop of each command the run lists as running would end, found as
   * {@link kill} finds it and signalled never: what a reader is told before the
   * press, and what names a command whose text is not shown. A command it finds
   * nothing for, or nothing it can tell from another's, is left out; null when
   * the processes could not be read. `ownPids` are those no other command's Stop
   * would end too.
   */
  async stopTargets(
    run: { id: string; teamId?: string | null },
    freshness: 'fresh' | 'readout' = 'readout',
  ): Promise<CommandStopTargets[] | null> {
    const open = await this.openCommands(run);
    if (open.length === 0) {
      return [];
    }
    const table = await scanPlainTable();
    if (table === null) {
      return null;
    }
    let candidates: Promise<PlainProcess[] | null> | null = null;
    const targets: { callId: string; pids: number[] }[] = [];
    for (const command of open) {
      if (command.command === null) {
        continue;
      }
      let pids: number[] | 'alike';
      if (command.waited) {
        const found = this.foregroundPids(run.id, command, open, table);
        // Each is signalled with the group it leads.
        pids =
          found === 'alike'
            ? found
            : table
                .filter(
                  (row) => found.includes(row.pid) || found.includes(row.pgid),
                )
                .map((row) => row.pid);
      } else {
        const rows = await this.detachedRows(
          run.id,
          command,
          open,
          table,
          () =>
            (candidates ??= this.reaper.readoutCandidates(run.id, freshness)),
        );
        if (rows === null) {
          return null;
        }
        pids = rows === 'alike' ? rows : rows.map((row) => row.pid);
      }
      if (pids !== 'alike' && pids.length > 0) {
        targets.push({ callId: command.id, pids });
      }
    }
    const matched = targets.flatMap(({ pids }) => pids);
    return targets.map(({ callId, pids }) => ({
      callId,
      pids,
      ownPids: pids.filter(
        (pid) => matched.indexOf(pid) === matched.lastIndexOf(pid),
      ),
    }));
  }

  /** Every command the run has open: the detached ones, then those the agent waits on. */
  private async openCommands(run: {
    id: string;
    teamId?: string | null;
  }): Promise<OpenCommand[]> {
    const [folded, foreground] = await Promise.all([
      this.fold(run.id),
      this.itemDao.openToolCallsOf(run, this.em.fork()),
    ]);
    const detached = new Map(folded.map((shell) => [shell.id, shell]));
    const ids = [
      ...new Set([
        ...detached.keys(),
        ...foreground.flatMap(
          (row) => asString(asRecord(parse(row.payload))?.id) ?? [],
        ),
      ]),
    ];
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.callRows(run.id, ids);
    return ids.map((id) => {
      const own = rows.filter(
        (row) => asString(asRecord(parse(row.payload))?.id) === id,
      );
      const shell = detached.get(id) ?? null;
      const waited = isWaitedOn(own);
      return {
        id,
        shell,
        waited,
        command: waited ? foregroundCommandOf(own) : (shell?.command ?? null),
      };
    });
  }

  /**
   * Stop a FOREGROUND command — one the agent is still waiting on.
   *
   * REPORTED as a Stop on a running terminal answering "that command is no
   * longer running" over a `pnpm dev` that ran on for twenty minutes. The panel
   * lists a command call the CLI has not answered as running, while this
   * service knew only DETACHED commands (`shell_open` rows), so every
   * foreground row was refused without a look.
   *
   * Found by ATTRIBUTION first and matching second. The search is confined to
   * the processes under this run's own live CLI processes
   * ({@link AgentSessionRegistry.processRoots}), so the looser needles
   * {@link commandNeedles} derives — needed because a shell execs the command
   * and the written text is gone from the table — can never reach the user's
   * own `pnpm dev` in another terminal. The CLI root itself is never a target.
   *
   * The whole TREE is stopped, not a group: a foreground command usually shares
   * its CLI's process group, so a group kill would fall back to the one pid and
   * leave everything it started (a dev server's own children) running.
   *
   * Nothing is written to the transcript. The CLI is still there, sees its
   * command exit, and answers the call itself — which is what takes the row
   * off the list.
   */
  private async killForeground(
    runId: string,
    callId: string,
    open: readonly NamedCommand[],
    listed: readonly number[] | null,
  ): Promise<ShellKillWire> {
    return (
      (await this.stopForeground(
        runId,
        callId,
        open,
        await this.callRows(runId, [callId]),
        listed,
      )) ?? {
        killed: false,
        reason:
          'geniro could not find this command among the agent’s processes — stop the turn to end it',
      }
    );
  }

  /**
   * {@link killForeground}'s search and signal, answering null when nothing
   * among the agent's processes runs the command — the one outcome
   * {@link kill} answers differently for a listed shell.
   */
  private async stopForeground(
    runId: string,
    callId: string,
    open: readonly NamedCommand[],
    rows: Item[],
    listed: readonly number[] | null,
  ): Promise<ShellKillWire | null> {
    if (!isWaitedOn(rows)) {
      // Answered already, or never this run's. Not an error: the list a user
      // pressed from is a snapshot, and a command that finished between the
      // render and the press is the ordinary race. It is also what scopes a
      // press to its OWN conversation.
      return { killed: false, reason: 'that command is no longer running' };
    }
    const command = foregroundCommandOf(rows);
    if (command === null) {
      return {
        killed: false,
        reason:
          'geniro cannot tell which process this is — the agent did not say what it ran',
      };
    }
    const roots = this.sessions.processRoots(runId);
    if (roots.length === 0) {
      return {
        killed: false,
        reason:
          'the agent process that started this command is gone, so geniro cannot tell which process is its own',
      };
    }
    const table = await listProcesses();
    const pids = this.foregroundPids(
      runId,
      { id: callId, command },
      open,
      table,
    );
    if (pids === 'alike') {
      return { killed: false, reason: READS_ALIKE };
    }
    if (pids.length === 0) {
      return null;
    }
    if (
      endsUnlisted(
        table.filter((row) => pids.includes(row.pid)),
        table,
        listed,
      )
    ) {
      return { killed: false, reason: ENDS_UNLISTED };
    }
    for (const pid of pids) {
      killProcessGroup(pid, 'SIGTERM', () => process.kill(pid, 'SIGTERM'));
    }
    setTimeout(() => {
      for (const pid of pids) {
        killProcessGroup(pid, 'SIGKILL', () => process.kill(pid, 'SIGKILL'));
      }
    }, GROUP_KILL_GRACE_MS).unref();
    return { killed: true, reason: null };
  }

  /**
   * The processes a command the agent waits on runs in, under the run's own live
   * CLIs, with everything they started; `alike` when they may as well be
   * another command's. While a process its live session recorded still runs,
   * even outside those trees, nothing else in them is searched in its stead:
   * its written text alone cannot tell two commands written alike apart, as two
   * `pnpm dev` the agent started in different folders.
   */
  private foregroundPids(
    runId: string,
    pressed: NamedCommand,
    open: readonly NamedCommand[],
    table: readonly ProcessRow[],
  ): number[] | 'alike' {
    const owned = this.sessions
      .processRoots(runId)
      .flatMap((root) => descendantsOf(table, root.pid));
    const held = this.recordedPids(runId, pressed.id, table);
    const { own, alike, shared } = this.apartFromOthers(
      runId,
      pressed,
      open,
      held.size === 0 ? owned : owned.filter(({ pid }) => held.has(pid)),
      table,
      held,
    );
    const isUnsure =
      held.size === 0
        ? isAmbiguous(own, alike)
        : own.length + alike.length > 1 || alike.some((pid) => shared.has(pid));
    return isUnsure
      ? 'alike'
      : [...withDescendants(table, own.length === 0 ? alike : own)];
  }

  /** The live processes the call's session recorded running its command, with everything they started since. */
  private recordedPids(
    runId: string,
    callId: string,
    table: readonly ProcessRow[],
  ): Set<number> {
    const recorded = new Set(
      this.sessions
        .recordedGroupsOf(runId, callId)
        ?.flatMap((group) => group.members.map(({ pid }) => pid)),
    );
    return withDescendants(
      table,
      table.map(({ pid }) => pid).filter((pid) => recorded.has(pid)),
    );
  }

  /** The calls that started these commands, each with its result once answered. */
  private callRows(runId: string, callIds: string[]): Promise<Item[]> {
    return this.itemDao.rowsByPayloadId(
      runId,
      ['tool_call', 'tool_result'],
      callIds,
      undefined,
      this.em.fork(),
    );
  }

  /**
   * The `shell_info` a killed command owes the transcript, and the count that
   * goes with it.
   *
   * TWO things, because the transcript and the badge are counted separately and
   * a kill has to reach both. The ROW is what every client's own fold retires —
   * same keys as `event-to-item.ts` writes, since this is the same close
   * arriving by another road. `Run.shellsOpen` is the live map `ChatService`
   * keeps off the CLI's own brackets, and nothing about a kill reaches those:
   * the launch was answered long ago and the process is now dead, so the CLI
   * will never bracket this command's end. Left alone, the badge would read
   * `working · waiting on background work` for the life of the session over a
   * command the user had just stopped — which is the exact defect, reached from
   * a new direction.
   */
  private async close(runId: string, shell: FoldedShell): Promise<void> {
    const em = this.em.fork();
    await persistItemAndEmit(
      {
        itemDao: this.itemDao,
        bus: this.bus,
        calls: this.calls,
        seqs: this.seqs,
      },
      em,
      {
        runId,
        // The member that STARTED it, carried over from the open: a close filed at
        // the wrong member is a row the team's own transcript cannot show.
        memberId: shell.memberId,
        seq: await this.seqs.reserve(runId),
        kind: 'shell_info',
        role: null,
        payload: {
          id: shell.id,
          workId: shell.workId,
          // The one key a CLI's own close never carries. Nothing branches on it
          // today; it is what makes a transcript say who ended the command, which
          // is the only question a reader has about a row that stops mid-run.
          killedByUser: true,
        },
      },
    );
    this.chats.noteShellClosed(runId, shell.workId, shell.memberId);
  }
}

/**
 * One open command as the FOLD knows it.
 *
 * `command` is nullable where {@link OpenShell}'s is not, and that difference is
 * the point: the wire shape is drawn on screen, where an id is a better label
 * than nothing, while a kill has to be able to tell "this is what it runs" from
 * "we could not read what it runs".
 */
interface FoldedShell {
  id: string;
  command: string | null;
  memberId: string | null;
  callId: string | null;
  startedAt: number;
  /** The CLI's own handle, from the open — see {@link ChatShellsService.kill}. */
  workId: string | null;
  /** Started by a delegate rather than by the agent itself. */
  delegate: boolean;
}

/** An open command as a Stop tells it from the others: null when its text cannot be read. */
interface NamedCommand {
  id: string;
  command: string | null;
}

interface OpenCommand extends NamedCommand {
  /** The detached command as the transcript knows it; null for one only waited on. */
  shell: FoldedShell | null;
  /** The agent has had no answer to the call that started it. */
  waited: boolean;
}

/** What a Stop of one command ends, and which of it is this command's alone. */
export interface CommandStopTargets {
  callId: string;
  pids: number[];
  ownPids: number[];
}

/** Whether a Stop would end one of `rows` that a reader was not shown: neither one of `listed` nor started by one. */
function endsUnlisted(
  rows: readonly ProcessRow[],
  table: readonly ProcessRow[],
  listed: readonly number[] | null,
): boolean {
  if (listed === null) {
    return false;
  }
  const covered = new Set(
    listed.flatMap((pid) => [
      pid,
      ...descendantsOf(table, pid).map((row) => row.pid),
    ]),
  );
  return rows.some((row) => !covered.has(row.pid));
}

/** Whether a call stands among its rows with no answer yet. */
function isWaitedOn(rows: readonly Item[]): boolean {
  return (
    rows.some((row) => row.kind === 'tool_call') &&
    !rows.some((row) => row.kind === 'tool_result')
  );
}

/** The command a call says it runs, or null when the agent did not say. */
function foregroundCommandOf(rows: readonly Item[]): string | null {
  const call = rows.find((row) => row.kind === 'tool_call');
  if (call === undefined) {
    return null;
  }
  const command = asString(
    asRecord(asRecord(parse(call.payload))?.input)?.command,
  );
  return command === null || command.trim() === '' ? null : command;
}

/** With no process recorded for a command, only one tree that reads as it, and as no other, is surely its. */
function isAmbiguous(
  own: readonly number[],
  alike: readonly number[],
): boolean {
  return own.length > 1 || alike.length > 0;
}

/** `pids` with everything they started, in tree order. */
function withDescendants(
  rows: readonly ProcessRow[],
  pids: readonly number[],
): Set<number> {
  return new Set(
    pids.flatMap((pid) => [
      pid,
      ...descendantsOf(rows, pid).map((row) => row.pid),
    ]),
  );
}

/** A payload that will not parse is a row this fold skips, never a throw. */
function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
