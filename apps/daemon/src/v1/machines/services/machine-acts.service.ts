import { Injectable } from '@nestjs/common';

import { MachineRuns } from './machine-runs.registry';

export type MachineAct =
  | { kind: 'message'; text: string }
  | { kind: 'stop' }
  | { kind: 'archive' }
  | { kind: 'unarchive' };

/**
 * What this Geniro does with a chat by itself, with no request of a window to
 * pass on: a card run again, a schedule's old chat put away.
 */
@Injectable()
export class MachineActs {
  private pass: (runId: string, act: MachineAct) => Promise<void> = () =>
    Promise.reject(new Error('nothing reaches the machine of this chat yet'));

  constructor(private readonly runs: MachineRuns) {}

  use(pass: typeof this.pass): void {
    this.pass = pass;
  }

  /** Done on the machine the chat runs on; false for a chat of this Mac, which the caller does itself. */
  async done(runId: string, act: MachineAct): Promise<boolean> {
    if (!this.runs.has(runId)) {
      return false;
    }
    await this.pass(runId, act);
    return true;
  }
}
