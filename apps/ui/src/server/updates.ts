import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import type { ServerUpdate } from '../shared/server-update';
import { isNewerVersion } from '../shared/version';

/** TWIN: what `scripts/server/update.sh` takes, with the id of the ask after a space. */
const VERSION = /^\d+\.\d+\.\d+(?:-beta\.\d+)?$/;
const TAKEN_WITHIN_MS = 10_000;
/** From the ask to the first word of the root service, which it says at once. */
const SAID_WITHIN_MS = 30_000;
/** Longer than `TimeoutStartSec` of `geniro-update.service`: whatever ran is over. */
const ENDED_AFTER_MS = 25 * 60_000;

/** TWIN: `say` in `scripts/server/update.sh`. */
const lastSchema = z.object({
  version: z.string(),
  id: z.string(),
  state: z.enum(['running', 'busy', 'done', 'failed']),
  problem: z.string(),
  at: z.iso.datetime(),
});

/** `busy`: an agent works here, ask again soon. */
export interface GivenWay {
  state: 'busy' | 'gone';
}

export interface ServerUpdatesDeps {
  version: string;
  /** Where the root service that updates Geniro is asked and answers. */
  dir: string;
  isBusy: () => Promise<boolean>;
  /** Starts no turn from here on: this service is about to be restarted. */
  leave: () => Promise<void>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

/**
 * Has the root service `geniro-update` bring in a version. This process has no
 * right to change its own program, so all it can say to that service is which
 * version under which id, and the service judges it again.
 */
export class ServerUpdates {
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;
  /** The one update asked of the root service. `atOnce`: its Mac cannot work with this version, so an agent at work holds nothing up. */
  private asked: { id: string; atOnce: boolean; at: number } | null = null;
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: ServerUpdatesDeps) {
    this.now = deps.now ?? Date.now;
    this.wait =
      deps.wait ??
      ((ms) =>
        new Promise((done) => {
          setTimeout(done, ms);
        }));
  }

  /** `atOnce` cuts off an agent at work, who goes on after the restart; `again` tries a version that failed before. */
  follow(
    wanted: string,
    how: { atOnce: boolean; again: boolean },
  ): Promise<ServerUpdate> {
    const mine = this.turn.then(() => this.followNow(wanted, how));
    this.turn = mine.catch(() => undefined);
    return mine;
  }

  private async followNow(
    wanted: string,
    { atOnce, again }: { atOnce: boolean; again: boolean },
  ): Promise<ServerUpdate> {
    if (!VERSION.test(wanted)) {
      throw new Error(`Not a version of Geniro: ${wanted}`);
    }
    if (!isNewerVersion(wanted, this.deps.version)) {
      return { state: 'current', problem: null };
    }
    const last = this.last();
    if (
      this.isTaken(last) ||
      (last?.state === 'running' &&
        this.now() - Date.parse(last.at) < ENDED_AFTER_MS)
    ) {
      return { state: 'running', problem: null };
    }
    if (
      last?.version === wanted &&
      ['running', 'failed'].includes(last.state) &&
      !again
    ) {
      return {
        state: 'failed',
        problem: last.problem || 'It was cut off before its end.',
      };
    }
    if (!atOnce && (await this.deps.isBusy())) {
      return { state: 'busy', problem: null };
    }
    const id = randomUUID();
    this.asked = { id, atOnce, at: this.now() };
    if (await this.handOver(`${wanted} ${id}`)) {
      return { state: 'running', problem: null };
    }
    this.asked = null;
    return { state: 'off', problem: null };
  }

  /** Handed over, and the root service has not said yet how it ended or that it runs. */
  private isTaken(last: z.infer<typeof lastSchema> | null): boolean {
    return (
      this.asked !== null &&
      this.now() - this.asked.at < SAID_WITHIN_MS &&
      last?.id !== this.asked.id
    );
  }

  /**
   * The new version is unpacked and asks for its turn. The judgement and the
   * end of all work here are one step: nothing starts between it and the restart.
   */
  async giveWay(id: string): Promise<GivenWay> {
    const atOnce = this.asked?.id === id && this.asked.atOnce;
    if (!atOnce && (await this.deps.isBusy())) {
      return { state: 'busy' };
    }
    await this.deps.leave();
    return { state: 'gone' };
  }

  private last(): z.infer<typeof lastSchema> | null {
    try {
      return lastSchema.parse(
        JSON.parse(readFileSync(join(this.deps.dir, 'update.json'), 'utf8')),
      );
    } catch {
      return null;
    }
  }

  /** False when nobody took it: the service is turned off, or was never installed. */
  private async handOver(ask: string): Promise<boolean> {
    const asked = join(this.deps.dir, 'ask', 'version');
    try {
      writeFileSync(asked, ask, { mode: 0o600 });
    } catch {
      return false;
    }
    const until = this.now() + TAKEN_WITHIN_MS;
    while (this.now() < until) {
      if (!existsSync(asked)) {
        return true;
      }
      await this.wait(200);
    }
    rmSync(asked, { force: true });
    return false;
  }
}
