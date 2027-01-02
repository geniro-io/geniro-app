import { createHash, randomUUID } from 'node:crypto';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { HomeAskOf } from '../../machines/machines.types';
import { HomeAsks } from '../../machines/services/home-asks.service';
import { HomeCards } from '../../machines/services/home-cards.service';
import { HomeCardDao } from '../dao/home-card.dao';
import { ChatPermits } from './chat-permits.service';

/**
 * This Mac's side of a card an agent on another machine raised about what is
 * kept here. The machine says what to check and when the card was pressed; what
 * is written is what was checked here, only when the row the user read shows
 * exactly that and their press on it passed through this Mac.
 */
@Injectable()
export class HomeCardsKeeper implements OnModuleInit {
  private readonly logger = new Logger(HomeCardsKeeper.name);

  constructor(
    private readonly home: HomeAsks,
    private readonly cards: HomeCards,
    private readonly kept: HomeCardDao,
    private readonly permits: ChatPermits,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.home.answers('cardPrepare', (runId, ask) => this.prepare(runId, ask));
    this.home.answers('cardWrite', (runId, ask) => this.write(runId, ask));
    this.cards.useKept((channel) => this.kept.cardsOf(channel));
    this.bus.allDeleted().subscribe((runId) => {
      void this.kept.forget(runId).catch((error: unknown) => {
        this.logger.warn(
          `cards of ${runId} were not cleared: ${String(error)}`,
        );
      });
    });
  }

  private async prepare(
    runId: string,
    { channel, args, memberId }: HomeAskOf<'cardPrepare'>,
  ): Promise<unknown> {
    const prepared = await this.cards
      .keeper(channel)
      .prepare(args, { runId, memberId });
    if (prepared.ok) {
      await this.kept.keep({
        id: randomUUID(),
        runId,
        channel,
        shown: digestOf(prepared),
        card: JSON.stringify(prepared.card),
      });
    }
    return prepared;
  }

  private async write(
    runId: string,
    { channel, request }: HomeAskOf<'cardWrite'>,
  ): Promise<unknown> {
    const press = this.permits.takePress(runId, request);
    if (press === null) {
      throw new ConflictException(
        'NOT_PRESSED_HERE',
        'This is kept on the Mac the chat was started from, and the card was not approved there',
      );
    }
    const row = await this.permits.rowOf(runId, request);
    const card =
      row === null ? null : await this.kept.take(runId, channel, digestOf(row));
    if (card === null) {
      throw new ConflictException(
        'CARD_NOT_AS_CHECKED',
        'The card does not show what was checked on the Mac, so nothing was written. Raise it again',
      );
    }
    return this.cards
      .keeper(channel)
      .write(JSON.parse(card.card), { ...press, runId, requestId: request });
  }
}

function digestOf({
  toolName,
  input,
}: {
  toolName: string;
  input: unknown;
}): string {
  return createHash('sha256')
    .update(JSON.stringify([toolName, sorted(input)]))
    .digest('hex');
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sorted);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, held]) => held !== undefined)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, held]) => [key, sorted(held)]),
  );
}
