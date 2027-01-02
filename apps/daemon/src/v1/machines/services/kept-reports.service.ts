import { randomUUID } from 'node:crypto';

import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { BaseException } from '@packages/common';

import type { McpToolResult } from '../../mcp/mcp.types';
import { KeptReportDao } from '../dao/kept-report.dao';
import type { HomeAskOf } from '../machines.types';
import { HomeAsks, MAC_AWAY_CODE, MAC_LEFT_CODE } from './home-asks.service';

const KEPT: McpToolResult = {
  content: [
    {
      type: 'text',
      text:
        'The Mac this chat was started from is not connected now. Geniro keeps this and puts it on the card this conversation works once the Mac is back: do not send it again. ' +
        'What somebody changed on the card meanwhile stays as they left it. A change of any OTHER card is not kept: make it when the Mac is back.',
    },
  ],
  isError: false,
};

/**
 * Has the Mac of a chat write what its agent says of its card, once and in
 * the order it was said: what does not get there is kept until that Mac is
 * back.
 */
@Injectable()
export class KeptReports implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KeptReports.name);
  private readonly turns = new Map<string, Promise<unknown>>();
  private stop: () => void = () => undefined;

  constructor(
    private readonly dao: KeptReportDao,
    private readonly home: HomeAsks,
  ) {}

  onModuleInit(): void {
    this.stop = this.home.onArrived((home) => {
      void this.deliverTo(home).catch((error: unknown) =>
        this.logger.warn(`kept reports wait on: ${String(error)}`),
      );
    });
  }

  onModuleDestroy(): void {
    this.stop();
  }

  send(runId: string, ask: HomeAskOf<'tool'>): Promise<McpToolResult> {
    // Before the wait for the Mac, in which somebody may change the card.
    const createdAt = new Date();
    return this.inTurn(runId, async () => {
      const once = randomUUID();
      if (await this.deliver(runId)) {
        try {
          return await this.home.ask(runId, { ...ask, once });
        } catch (error) {
          if (!isAway(error)) {
            throw error;
          }
        }
      }
      await this.dao.keep({
        id: once,
        runId,
        ask: JSON.stringify(ask),
        createdAt,
      });
      return KEPT;
    });
  }

  private async deliverTo(home: string): Promise<void> {
    for (const runId of await this.dao.runIds()) {
      if (this.home.homeOf(runId) === home) {
        await this.inTurn(runId, () => this.deliver(runId));
      }
    }
  }

  /** False while something of this chat still waits for its Mac. */
  private async deliver(runId: string): Promise<boolean> {
    for (const { id, ask, createdAt } of await this.dao.of(runId)) {
      try {
        const said = await this.home.ask(runId, {
          ...(JSON.parse(ask) as HomeAskOf<'tool'>),
          once: id,
          late: Math.max(0, Date.now() - createdAt.getTime()),
        });
        if (said.isError) {
          this.logger.warn(
            `a kept report of ${runId} was refused: ${JSON.stringify(said.content).slice(0, 500)}`,
          );
        }
      } catch (error) {
        if (isAway(error)) {
          return false;
        }
        this.logger.warn(
          `a kept report of ${runId} was refused: ${String(error)}`,
        );
      }
      await this.dao.drop(id);
    }
    return true;
  }

  private inTurn<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(runId) ?? Promise.resolve()).then(work);
    const settled = turn.catch(() => undefined);
    this.turns.set(runId, settled);
    void settled.then(() => {
      if (this.turns.get(runId) === settled) {
        this.turns.delete(runId);
      }
    });
    return turn;
  }
}

function isAway(error: unknown): boolean {
  return (
    error instanceof BaseException &&
    (error.errorCode === MAC_AWAY_CODE || error.errorCode === MAC_LEFT_CODE)
  );
}
