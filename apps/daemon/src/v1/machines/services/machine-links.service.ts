import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import type { AgentKind } from '../../runs/runs.types';
import type {
  MachineLink,
  MachineLinksConfig,
  MachinePlaces,
} from '../machines.types';
import { machineLocation } from '../utils/machine-location';

/** A machine chats can be reached on now. */
export type OpenLink = MachineLink & { port: number; session: string };

/**
 * The machines of the user's own as Electron main last pushed them, in memory
 * only: it holds the tunnels and the sessions.
 */
@Injectable()
export class MachineLinks {
  private links: readonly MachineLink[] = [];
  private told = false;
  private readonly agents = new Map<string, readonly AgentKind[]>();
  private readonly listeners = new Set<() => void>();

  set({ machines }: MachineLinksConfig): void {
    for (const { session } of machines) {
      if (session !== null) {
        registerSecret(session, 'machine session');
      }
    }
    this.told = true;
    if (JSON.stringify(this.links) !== JSON.stringify(machines)) {
      this.links = machines;
      this.announce();
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  all(): readonly MachineLink[] {
    return this.links;
  }

  nameOf(machineId: string): string | null {
    return this.links.find(({ id }) => id === machineId)?.name ?? null;
  }

  /** The user took the machine out of Geniro; unknown until main said which there are. */
  isRemoved(machineId: string): boolean {
    return this.told && !this.links.some(({ id }) => id === machineId);
  }

  /** The machine when it answers now, else null. */
  open(machineId: string): OpenLink | null {
    const link = this.links.find(({ id }) => id === machineId);
    return link?.state === 'ready' &&
      link.port !== null &&
      link.session !== null
      ? { ...link, port: link.port, session: link.session }
      : null;
  }

  /** The machine, or the refusal that says why nothing can be asked of it; nothing was sent. */
  require(machineId: string, knownAs?: string): OpenLink {
    const open = this.open(machineId);
    if (open !== null) {
      return open;
    }
    const link = this.links.find(({ id }) => id === machineId);
    if (link === undefined) {
      throw this.told
        ? new ConflictException(
            'MACHINE_REMOVED',
            `${knownAs ?? 'The machine this runs on'} is not in Settings → Machines any more`,
          )
        : unreachable(knownAs ?? 'The machine this runs on');
    }
    throw link.state === 'needs-update'
      ? new ConflictException(
          'MACHINE_NEEDS_UPDATE',
          `Geniro on ${link.name} is too old or too new for this one. Update it in Settings → Machines`,
        )
      : unreachable(link.name);
  }

  /** The CLIs a machine said it has. */
  setAgents(machineId: string, agents: readonly AgentKind[]): void {
    if (this.agents.get(machineId)?.join() !== agents.join()) {
      this.agents.set(machineId, agents);
      this.announce();
    }
  }

  agentsOf(machineId: string): readonly AgentKind[] {
    return this.agents.get(machineId) ?? [];
  }

  places(): MachinePlaces {
    return {
      machines: this.links.map((link) => ({
        location: machineLocation(link.id),
        name: link.name,
        state: link.state,
        silentSince: link.silentSince,
        agents: [...this.agentsOf(link.id)],
      })),
    };
  }

  private announce(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function unreachable(name: string): ConflictException {
  return new ConflictException(
    'MACHINE_UNREACHABLE',
    `${name} is not answering. Nothing was sent or changed`,
  );
}
