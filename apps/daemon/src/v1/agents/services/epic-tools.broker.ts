import { Injectable, Logger } from '@nestjs/common';

import type {
  EpicToolAnswer,
  PlanEpicArgs,
  ReportEpicCheckArgs,
} from '../../tasks/epics.types';

export interface EpicToolHandler {
  propose(runId: string, args: PlanEpicArgs): Promise<EpicToolAnswer>;
  reportCheck(
    runId: string,
    args: ReportEpicCheckArgs,
  ): Promise<EpicToolAnswer>;
}

/** Where the tasks module answers the epic tools of geniro's own MCP server, which may not import it. */
@Injectable()
export class EpicToolsBroker {
  private readonly logger = new Logger(EpicToolsBroker.name);
  private handler: EpicToolHandler | null = null;

  install(handler: EpicToolHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) {
        this.handler = null;
      }
    };
  }

  installed(): boolean {
    return this.handler !== null;
  }

  propose(runId: string, args: PlanEpicArgs): Promise<EpicToolAnswer> {
    return this.guarded((handler) => handler.propose(runId, args));
  }

  reportCheck(
    runId: string,
    args: ReportEpicCheckArgs,
  ): Promise<EpicToolAnswer> {
    return this.guarded((handler) => handler.reportCheck(runId, args));
  }

  private async guarded(
    call: (handler: EpicToolHandler) => Promise<EpicToolAnswer>,
  ): Promise<EpicToolAnswer> {
    if (this.handler === null) {
      return { status: 'failed', reason: 'the task board is not available' };
    }
    try {
      return await call(this.handler);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`an epic tool failed: ${reason}`);
      return { status: 'failed', reason };
    }
  }
}
