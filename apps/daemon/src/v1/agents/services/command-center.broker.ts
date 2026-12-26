import { Injectable } from '@nestjs/common';

import { HostSinkBroker } from './host-sink.broker';

/** Which chat's roster one turn acts on. */
export interface CommandCenterSink {
  managerRunId: string;
  /** Set on a project's own chat: the one project whose threads it reaches. */
  projectId?: string;
}

/**
 * Says a turn is the command center's manager, or a project's own chat. Read
 * synchronously by the tool listing: the manager's own tools are offered only
 * to it, a project's chat gets the four that read, message, start and answer
 * threads, and both go without the tools that reach other threads one at a time.
 */
@Injectable()
export class CommandCenterBroker extends HostSinkBroker<CommandCenterSink> {
  canManage(runId: string, memberId: string): boolean {
    return this.sinkOf(runId, memberId)?.projectId === undefined
      ? this.has(runId, memberId)
      : false;
  }

  /** The manager's turn, or a project chat's, which reaches its project's threads alone. */
  canReachThreads(runId: string, memberId: string): boolean {
    return this.has(runId, memberId);
  }
}
