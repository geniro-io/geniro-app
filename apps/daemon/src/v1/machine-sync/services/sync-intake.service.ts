import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import type { SyncedPart } from '../../machines/adapters/synced-part';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { RunHomes } from '../../machines/services/run-homes.registry';
import type { SyncErased } from '../machine-sync.types';
import { HomeStores } from './home-stores.service';
import { SYNCED_PARTS } from './machine-sync.service';

/** The fact that says by which access its Mac last came. */
const ACCESS = 'access';

const takenOut = (): ConflictException =>
  new ConflictException(
    'MAC_NOT_LET_IN',
    'This Mac was taken out here. What it sent was not kept.',
  );

/** The machine's side: what a Mac that sends its chats here is told and gives. */
@Injectable()
export class SyncIntake {
  private readonly logger = new Logger(SyncIntake.name);
  /** Each Mac's requests, one after another: a give is judged by what the look before it said. */
  private readonly turns = new Map<string, Promise<unknown>>();
  /** Accesses taken back since the start; each line for a Mac has an id of its own, so none comes back. */
  private readonly ended = new Set<string>();
  /** How often nobody was left. */
  private emptied = 0;

  constructor(
    @Inject(SYNCED_PARTS)
    private readonly parts: readonly SyncedPart<unknown, unknown>[],
    private readonly homes: HomeStores,
    private readonly runs: RunHomes,
    private readonly inbox: ThreadInboxService,
    private readonly acts: MachineActs,
  ) {}

  /** `access` is what lets that Mac in here, as the gateway says it. */
  read(home: string, id: string, access?: string): Promise<unknown> {
    const part = this.find(id);
    const since = this.emptied;
    return this.inTurn(home, async () => {
      // Asked before its Mac was taken out: it lets nobody in again.
      if (
        this.emptied !== since ||
        (access !== undefined && this.ended.has(access))
      ) {
        throw takenOut();
      }
      const store = await this.homes.admit(home);
      if (access !== undefined) {
        await store.setFact(ACCESS, access);
      }
      return part.read(home);
    });
  }

  take(home: string, id: string, given: unknown): Promise<void> {
    const part = this.find(id);
    const checked = part.givenSchema.safeParse(given);
    if (!checked.success) {
      const [issue] = checked.error.issues;
      throw new BadRequestException(
        'SYNC_GIVEN_UNKNOWN',
        `${issue?.path.join('.')}: ${issue?.message}`,
      );
    }
    return this.inTurn(home, () => {
      // Sent before its Mac was taken out: it would stand here with nobody left to take it away.
      if (this.homes.isShut(home)) {
        throw takenOut();
      }
      return part.take(home, checked.data);
    });
  }

  /**
   * What let a Mac in is taken back: everything it gave goes, and with no
   * `access` everything any of them gave. What chats here wrote and it has not
   * got is put away instead, and is there again once that Mac is let in.
   */
  async erase(access: string | null): Promise<SyncErased> {
    this.requireMachine();
    if (access === null) {
      this.emptied += 1;
    } else {
      this.ended.add(access);
    }
    const erased: SyncErased = { unreturned: [], left: [] };
    for (const home of this.homes.known()) {
      await this.inTurn(home, async () => {
        const isLeft = this.homes.isLeft(home);
        const store = await this.homes.open(home);
        if (access !== null && (await store.fact(ACCESS)) !== access) {
          if (isLeft) {
            await this.homes.leave(home);
          }
          return;
        }
        await this.endPermissions(home);
        await this.homes.close(home);
        const unreturned: string[] = [];
        const left: string[] = [];
        for (const part of this.parts) {
          unreturned.push(...(await part.unreturned(home)));
          left.push(...(await part.erase(home)));
        }
        erased.unreturned.push(...unreturned);
        erased.left.push(...left);
        // Kept with what is left too: by it the next try knows whose it was.
        await (unreturned.length + left.length === 0
          ? this.homes.erase(home)
          : this.homes.leave(home));
      });
    }
    return erased;
  }

  /** Nobody is left to take back what the user of that Mac allowed its chats here. */
  private async endPermissions(home: string): Promise<void> {
    for (const given of await this.inbox.allowedFromElsewhere()) {
      if (this.runs.of(given.runId)?.geniroId !== home) {
        continue;
      }
      await this.acts
        .perform(given.runId, {
          kind: 'permissionEnded',
          managerRunId: given.managerRunId,
          permission: {
            ...given.permission,
            endedAt: new Date().toISOString(),
          },
          ended: 'user',
        })
        .catch((error: unknown) => {
          this.logger.error(
            `${given.runId} was not told that its permission is over: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
    }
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
