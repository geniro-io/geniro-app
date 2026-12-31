import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import type {
  ActionPressResult,
  ActionSpec,
  ActionStopInput,
  ActionStopSpec,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { maskedCommand } from '../utils/command-text';
import { asRecord, asString, parseJsonColumn } from '../utils/json-util';
import {
  isDelegateCall,
  launchingCallOf,
  shellCommandOf,
  type StrandedShell,
  strandedShells,
} from '../utils/open-shells';
import {
  groupSubtree,
  isGroupAnchored,
  readCommands,
} from '../utils/process-descendants';
import type { StopCandidate } from '../utils/run-process-scan';
import { AgentSessionRegistry } from './agent-session.registry';
import { RunProcessReaper } from './run-process-reaper.service';

/** A stop target's command as the card shows it; argv can run long. */
const STOP_COMMAND_MAX = 200;

const NAME_A_PID =
  'start the process detached and publish stop.pid instead — e.g. ' +
  '`nohup <command> > <log> 2>&1 & echo $!` prints its pid';

/**
 * The processes a stop action stops: chosen when the agent publishes it, from
 * the run's own processes as {@link RunProcessReaper.stopCandidates} allows,
 * and stopped on a press by {@link RunProcessReaper.stopRecorded} — never by a
 * pid alone, never by a command-text match across the machine.
 */
@Injectable()
export class ActionStopService {
  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    private readonly reaper: RunProcessReaper,
    private readonly runDao: RunDao,
    private readonly sessions: AgentSessionRegistry,
  ) {}

  /**
   * The targets of a stop published by the conversation filed under `nodeId`,
   * or why there are none. A reason goes back to the agent.
   */
  async resolve(
    runId: string,
    memberId: string | null,
    stop: ActionStopInput,
  ): Promise<ActionStopSpec | { reason: string }> {
    try {
      if (stop.pid !== undefined) {
        const candidates = await this.reaper.stopCandidates(runId);
        const row = candidates.find((process) => process.pid === stop.pid);
        return row === undefined
          ? {
              reason:
                `pid ${stop.pid} is not a running process of this chat that can be stopped — it must be ` +
                'one this chat started, never your own process or its tool servers',
            }
          : { targets: [targetOf(row)] };
      }
      return await this.resolveShell(runId, memberId, stop.shell ?? '');
    } catch (err) {
      if (err instanceof BadRequestException) {
        return { reason: err.message };
      }
      throw err;
    }
  }

  /** Stops what `spec` recorded, as the outcome a press writes. */
  async stop(runId: string, spec: ActionSpec): Promise<ActionPressResult> {
    const targets = (spec.targets ?? []).map((target) => ({
      pid: target.pid,
      startedAt: Date.parse(target.startedAt),
    }));
    if (
      targets.length === 0 ||
      targets.some((target) => Number.isNaN(target.startedAt))
    ) {
      return {
        state: 'failed',
        error: 'this action names no process geniro can confirm',
      };
    }
    try {
      const { stopped } = await this.reaper.stopRecorded(runId, targets);
      return stopped.length === 0
        ? { state: 'stopped', alreadyStopped: true }
        : { state: 'stopped' };
    } catch (err) {
      if (err instanceof BadRequestException) {
        return { state: 'failed', error: err.message };
      }
      throw err;
    }
  }

  /**
   * Every other command the run has open, in the background or waited on, so
   * this one never takes a process of theirs.
   */
  private async otherCommands(
    runId: string,
    runRows: Awaited<ReturnType<ItemDao['shellRows']>>,
    memberId: string | null,
    shell: StrandedShell,
    em: EntityManager,
  ): Promise<{ callId: string | null; command: string }[]> {
    const others = membersOf(runRows).flatMap((memberRows) =>
      strandedShells(memberRows).filter(
        (open) =>
          !(
            memberRows[0]?.memberId === memberId && open.workId === shell.workId
          ),
      ),
    );
    const [calls, waited] = await Promise.all([
      this.itemDao.toolCallsByIds(
        runId,
        others.flatMap((open) =>
          open.toolCallId === null ? [] : [open.toolCallId],
        ),
        em,
      ),
      this.itemDao.openToolCallsOf(
        (await this.runDao.getById(runId, em)) ?? { id: runId },
        em,
      ),
    ]);
    return [
      ...others.flatMap((open) => {
        const call = launchingCallOf(open, calls);
        const command =
          call === undefined ? null : shellCommandOf(call.payload);
        return command === null ? [] : [{ callId: open.toolCallId, command }];
      }),
      ...waited.flatMap((call) => {
        const payload = asRecord(parseJsonColumn(call.payload));
        const callId = asString(payload?.id);
        const command = asString(asRecord(payload?.input)?.command);
        return command === null ||
          (callId === shell.toolCallId && call.memberId === memberId)
          ? []
          : [{ callId, command }];
      }),
    ];
  }

  /** The pids among `candidates` that a live session recorded for a call. */
  private recordedFor(
    runId: string,
    callId: string | null,
    candidates: readonly StopCandidate[],
  ): Set<number> {
    const groups =
      callId === null ? null : this.sessions.recordedGroupsOf(runId, callId);
    return groupSubtree(
      candidates,
      (groups ?? []).filter((group) => isGroupAnchored(group, candidates)),
    );
  }

  private async resolveShell(
    runId: string,
    memberId: string | null,
    shellId: string,
  ): Promise<ActionStopSpec | { reason: string }> {
    const em = this.em.fork();
    const runRows = await this.itemDao.shellRows(runId, em);
    const rows = runRows.filter((row) => row.memberId === memberId);
    const shells = strandedShells(rows);
    // The fold keys a member's shells by work id, and an ACP work id is a call
    // id each session restarts — so another conversation's shell by the same
    // id is only visible in the rows, and makes the id ambiguous.
    const callsNaming = new Set(
      rows.flatMap((row) => {
        const open = asRecord(parseJsonColumn(row.payload));
        return row.kind === 'shell_open' &&
          (asString(open?.workId) === shellId || asString(open?.id) === shellId)
          ? [asString(open?.callId) || null]
          : [];
      }),
    );
    if (callsNaming.size > 1) {
      return {
        reason: `"${shellId}" names background commands in more than one conversation, so geniro cannot tell which one is yours; ${NAME_A_PID}`,
      };
    }
    const shell = shells.find(
      (open) => open.workId === shellId || open.toolCallId === shellId,
    );
    const calls = await this.itemDao.toolCallsByIds(
      runId,
      shells.flatMap((open) =>
        open.toolCallId === null ? [] : [open.toolCallId],
      ),
      em,
    );
    // A delegate's command is never a shell of the agent's own.
    const commandOf = (open: StrandedShell): string | null => {
      const call = launchingCallOf(open, calls);
      return call === undefined || isDelegateCall(call)
        ? null
        : shellCommandOf(call.payload);
    };
    if (shell === undefined) {
      // Ids only: a member's other conversations share these rows, and their
      // command lines are not this conversation's to read.
      const running = shells.map((open) => open.workId);
      return {
        reason:
          `no background command "${shellId}" is running here. ` +
          (running.length === 0
            ? `None is; ${NAME_A_PID}.`
            : `Running: ${running.join(', ')}. A command started a moment ago may not be listed yet — ${NAME_A_PID}.`),
      };
    }
    const command = commandOf(shell);
    if (command === null) {
      return {
        reason: `geniro cannot tell which process "${shellId}" is — the call that started it names no command; ${NAME_A_PID}`,
      };
    }
    const others = await this.otherCommands(
      runId,
      runRows,
      memberId,
      shell,
      em,
    );
    const candidates = await this.reaper.stopCandidates(runId);
    const its = this.recordedFor(runId, shell.toolCallId, candidates);
    const theirs = others.map(({ callId }) =>
      this.recordedFor(runId, callId, candidates),
    );
    // One whose processes are known apart claims no more by its text.
    const rivals = others.filter((_other, index) => {
      const pids = [...(theirs[index] ?? [])];
      return pids.length === 0 || pids.some((pid) => its.has(pid));
    });
    const { own, alike } = readCommands(
      candidates.filter(({ pid }) =>
        its.size > 0 ? its.has(pid) : !theirs.some((pids) => pids.has(pid)),
      ),
      [command, ...rivals.map((other) => other.command)],
    ).of(0);
    if (own.length + alike.length === 0) {
      return {
        reason: `"${shellId}" runs no process of this chat that can be stopped; ${NAME_A_PID}`,
      };
    }
    // The command text is all that ties a shell to a process, and the same
    // command in another shell or agent of the run matches it as well.
    if (own.length > 1) {
      return {
        reason: `the command of "${shellId}" matches ${own.length} separate processes of this chat, so geniro cannot tell which one is that shell; ${NAME_A_PID}`,
      };
    }
    if (alike.length > 0) {
      return {
        reason: `the command of "${shellId}" reads the same as another running command of this chat, so geniro cannot tell which process is that shell; ${NAME_A_PID}`,
      };
    }
    return {
      shellId: shell.workId,
      targets: candidates
        .filter((row) => own.includes(row.pid))
        .map((row) => targetOf(row)),
    };
  }
}

/** The rows of one member's shells, each fold's own. */
function membersOf<T extends { memberId: string | null }>(rows: readonly T[]) {
  return [...new Set(rows.map((row) => row.memberId))].map((member) =>
    rows.filter((row) => row.memberId === member),
  );
}

function targetOf(
  row: StopCandidate,
): NonNullable<ActionSpec['targets']>[number] {
  return {
    pid: row.pid,
    startedAt: new Date(row.startedAt).toISOString(),
    command: shown(row.args),
  };
}

/** One line, masked ({@link maskedCommand}), cut to what a card shows. */
function shown(command: string): string {
  const line = maskedCommand(command).replace(/\s+/g, ' ').trim();
  return line.length > STOP_COMMAND_MAX
    ? `${line.slice(0, STOP_COMMAND_MAX - 1)}…`
    : line;
}
