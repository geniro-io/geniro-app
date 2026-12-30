import { Inject, Injectable } from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import { environment } from '../../../environments';
import type { SyncedPart } from '../../machines/adapters/synced-part';
import { HomeStores } from './home-stores.service';
import { SYNCED_PARTS } from './machine-sync.service';

/** The machine's side: what a Mac that sends its chats here is told and gives. */
@Injectable()
export class SyncIntake {
  /** Each Mac's requests, one after another: a give is judged by what the look before it said. */
  private readonly turns = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(SYNCED_PARTS)
    private readonly parts: readonly SyncedPart<unknown, unknown>[],
    private readonly homes: HomeStores,
  ) {}

  read(home: string, id: string): Promise<unknown> {
    const part = this.find(id);
    return this.inTurn(home, () => part.read(home));
  }

  take(home: string, id: string, given: unknown): Promise<void> {
    const part = this.find(id);
    const checked = part.givenSchema.parse(given);
    return this.inTurn(home, () => part.take(home, checked));
  }

  /** That Mac is let in no more: everything it gave goes. */
  erase(home: string): Promise<void> {
    this.requireMachine();
    return this.inTurn(home, async () => {
      for (const part of this.parts) {
        await part.erase(home);
      }
      await this.homes.erase(home);
    });
  }

  private find(id: string): SyncedPart<unknown, unknown> {
    this.requireMachine();
    const part = this.parts.find((known) => known.id === id);
    if (part === undefined) {
      throw new NotFoundException('SYNC_PART_UNKNOWN', `no part: ${id}`);
    }
    return part;
  }

  private requireMachine(): void {
    if (!environment.windowless) {
      throw new ConflictException(
        'NOT_A_MACHINE',
        'Only a Geniro without a window works with what a Mac keeps.',
      );
    }
  }

  private inTurn<T>(home: string, work: () => Promise<T>): Promise<T> {
    const before = this.turns.get(home) ?? Promise.resolve();
    const mine = before.then(work, work);
    this.turns.set(home, mine);
    return mine;
  }
}
