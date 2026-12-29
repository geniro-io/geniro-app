import { Injectable } from '@nestjs/common';

/**
 * The chats this Geniro only keeps a copy of, each with the machine it runs on.
 * Asked on every request and every event, so it is held in memory and never
 * read from the database there.
 */
@Injectable()
export class MachineRuns {
  private readonly machines = new Map<string, string>();

  add(runId: string, machineId: string): void {
    this.machines.set(runId, machineId);
  }

  remove(runId: string): void {
    this.machines.delete(runId);
  }

  has(runId: string): boolean {
    return this.machines.has(runId);
  }

  machineOf(runId: string): string | null {
    return this.machines.get(runId) ?? null;
  }

  on(machineId: string): string[] {
    return [...this.machines]
      .filter(([, machine]) => machine === machineId)
      .map(([runId]) => runId);
  }
}
