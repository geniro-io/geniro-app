import { Injectable, Logger } from '@nestjs/common';

import type {
  RosterThreadResolution,
  TaskAttachAnswer,
  TaskDetachAnswer,
  TaskLinkHandler,
  TaskLinkOutcome,
} from '../chat.types';
import { CommandCenterBroker } from './command-center.broker';
import { CommandCenterOpsBroker } from './command-center-ops.broker';

const UNAVAILABLE = 'The task board is not available.';

/** Who calls a link tool, and the thread it names, if any. */
export interface TaskLinkCaller {
  runId: string;
  memberId: string;
  /** A roster thread the command center's manager named; absent is the caller's own thread. */
  thread?: string;
}

/**
 * The rendezvous behind `attach_task` and `detach_task`: the tasks module
 * INSTALLS its link service here at boot, on `TaskBoardBroker`'s terms, since
 * the MCP host may not import it. Settles which thread a call links — the
 * caller's own, or a roster thread only the command center's manager may
 * name. Never throws.
 */
@Injectable()
export class TaskLinkBroker {
  private readonly logger = new Logger(TaskLinkBroker.name);
  private handler: TaskLinkHandler | null = null;

  constructor(
    private readonly managers: CommandCenterBroker,
    private readonly ops: CommandCenterOpsBroker,
  ) {}

  /** Whether the link service is installed: the tools are offered only then, as the board's are. */
  installed(): boolean {
    return this.handler !== null;
  }

  /** Whether this caller may name another thread: only the command center's manager, during its turn. */
  mayNameThread(runId: string, memberId: string): boolean {
    return this.managers.canManage(runId, memberId);
  }

  /** Install the link service; the disposer removes only this install. */
  install(handler: TaskLinkHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) {
        this.handler = null;
      }
    };
  }

  attach(
    caller: TaskLinkCaller,
    task: string,
  ): Promise<TaskLinkOutcome<TaskAttachAnswer>> {
    return this.guarded('attach_task', caller, (handler, targetRunId) =>
      handler.attach({ task, targetRunId, callerRunId: caller.runId }),
    );
  }

  detach(
    caller: TaskLinkCaller,
    task: string | undefined,
  ): Promise<TaskLinkOutcome<TaskDetachAnswer>> {
    return this.guarded('detach_task', caller, (handler, targetRunId) =>
      handler.detach(
        task === undefined ? { targetRunId } : { task, targetRunId },
      ),
    );
  }

  private async guarded<T>(
    tool: string,
    caller: TaskLinkCaller,
    call: (
      handler: TaskLinkHandler,
      targetRunId: string,
    ) => Promise<T | { refused: string }>,
  ): Promise<TaskLinkOutcome<T>> {
    const handler = this.handler;
    if (handler === null) {
      return { refused: UNAVAILABLE };
    }
    try {
      const target = await this.targetOf(caller, tool);
      if (typeof target !== 'string') {
        return target;
      }
      return await call(handler, target);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`${tool} failed for run ${caller.runId}: ${reason}`);
      return {
        error: `The board could not answer: ${reason}`,
        failure: 'internal',
      };
    }
  }

  private async targetOf(
    caller: TaskLinkCaller,
    tool: string,
  ): Promise<
    string | { refused: string } | { error: string; failure: 'internal' }
  > {
    if (caller.thread === undefined) {
      return caller.runId;
    }
    if (!this.mayNameThread(caller.runId, caller.memberId)) {
      return {
        refused: `Only the command center may name another thread. Leave \`thread\` out to ${tool === 'detach_task' ? 'unlink' : 'link'} your own thread.`,
      };
    }
    const found = await this.ops.resolveThread(caller.runId, caller.thread);
    if ('error' in found) {
      return { error: found.error, failure: 'internal' };
    }
    return found.status === 'resolved'
      ? found.runId
      : unresolvedText(caller.thread, found);
  }
}

function unresolvedText(
  name: string,
  found: Extract<RosterThreadResolution, { status: 'unresolved' }>,
): { refused: string } {
  const candidates = found.candidates
    .map((row) => `${row.handle} "${row.title}"`)
    .join(', ');
  const why =
    found.code === 'AMBIGUOUS_TARGET'
      ? `"${name}" fits more than one roster thread`
      : found.code === 'NOT_MANAGED'
        ? `"${name}" is not on your roster`
        : `no roster thread is called "${name}"`;
  return {
    refused: `${found.code}: ${why}.${candidates === '' ? '' : ` Candidates: ${candidates}.`} Ask the user which thread they meant.`,
  };
}
