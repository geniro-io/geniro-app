import { Injectable } from '@nestjs/common';

/**
 * The chats this Geniro only keeps a copy of, each with the machine it runs on.
 * Asked on every request and every event, so it is held in memory and never
 * read from the database there.
 */
@Injectable()
export class MachineRuns {
  private readonly machines = new Map<string, string>();
  private readonly leaving = new Set<string>();

  add(runId: string, machineId: string): void {
    this.leaving.delete(runId);
    this.machines.set(runId, machineId);
  }

  remove(runId: string): void {
    this.leaving.delete(runId);
    this.machines.delete(runId);
  }

  /** The copy is being deleted: nothing the machine still answers may be written into it. */
  leave(runId: string): void {
    if (this.machines.has(runId)) {
      this.leaving.add(runId);
    }
  }

  /** The delete did not go through: the copy goes on. */
  stay(runId: string): void {
    this.leaving.delete(runId);
  }

  /** Whether what `machineId` says of the chat is still copied. */
  follows(runId: string, machineId: string): boolean {
    return this.machineOf(runId) === machineId && !this.leaving.has(runId);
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
