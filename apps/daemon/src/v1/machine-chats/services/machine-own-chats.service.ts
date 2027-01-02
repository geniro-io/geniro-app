import { Injectable, Logger } from '@nestjs/common';

import { MachineClient } from '../../machines/services/machine-client.service';
import type { OpenLink } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { RemovedCopyDao } from '../dao/removed-copy.dao';
import { OwnChatsSchema } from '../machine-chats.types';
import { MachineCopiesService } from './machine-copies.service';

const LOOK_AFTER_MS = 1_000;

interface Looking {
  running: Promise<void>;
  timer: NodeJS.Timeout | null;
  /** Chats it told of that are not its own: another Mac's, or the app's. */
  notOwn: Set<string>;
  asked: Set<string>;
}

/** Brings the chats the user began in a machine's own window into the list of this Mac. */
@Injectable()
export class MachineOwnChats {
  private readonly logger = new Logger(MachineOwnChats.name);
  private readonly machines = new Map<string, Looking>();

  constructor(
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly copies: MachineCopiesService,
    private readonly removed: RemovedCopyDao,
  ) {}

  /** The machine tells of a chat this Mac may know nothing of. One whose row changed may be its own by now, out of the archive for one. */
  heardOf(link: OpenLink, runId: string, isChanged = false): void {
    const looking = this.lookingAt(link.id);
    if (isChanged) {
      looking.notOwn.delete(runId);
    }
    if (this.runs.has(runId) || looking.notOwn.has(runId)) {
      return;
    }
    looking.asked.add(runId);
    looking.timer ??= setTimeout(() => {
      looking.timer = null;
      void this.look(link);
    }, LOOK_AFTER_MS).unref();
  }

  /** Never throws: what failed is looked for again with the next word or connection. */
  async look(link: OpenLink): Promise<void> {
    const looking = this.lookingAt(link.id);
    looking.running = looking.running
      .then(() => this.bring(link, looking))
      .catch((error: unknown) => {
        this.logger.warn(
          `the own chats of a machine did not come: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    await looking.running;
  }

  stop(): void {
    for (const { timer } of this.machines.values()) {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
    this.machines.clear();
  }

  private async bring(link: OpenLink, looking: Looking): Promise<void> {
    const asked = [...looking.asked];
    looking.asked.clear();
    const { runIds } = OwnChatsSchema.parse(
      await this.client.json(link, {
        method: 'GET',
        path: '/v1/machine-exchange/chats',
        guest: false,
      }),
    );
    const removed = await this.removed.of(link.id);
    for (const runId of asked) {
      if (!runIds.includes(runId) || removed.has(runId)) {
        looking.notOwn.add(runId);
      }
    }
    for (const runId of runIds) {
      if (!this.runs.has(runId) && !removed.has(runId)) {
        // One that cannot be copied keeps no other away.
        await this.copy(link, runId).catch((error: unknown) => {
          this.logger.warn(`${runId} did not come: ${String(error)}`);
        });
      }
    }
  }

  /** With what was read of it there: an old chat is no news here. */
  private async copy(link: OpenLink, runId: string): Promise<void> {
    const page = await this.copies.whole(link, runId);
    const { run } = page;
    await this.copies.adopt(link, page, {
      mac: {
        color: run.color,
        notes: run.notes,
        seen_at: run.seen_at,
        last_read_root_seq: run.last_read_root_seq,
      },
      source: null,
    });
  }

  private lookingAt(machineId: string): Looking {
    const known = this.machines.get(machineId) ?? {
      running: Promise.resolve(),
      timer: null,
      notOwn: new Set(),
      asked: new Set(),
    };
    this.machines.set(machineId, known);
    return known;
  }
}
