import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import type { AgentKind } from '../../runs/runs.types';
import type {
  GitIdentity,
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
  private git: GitIdentity | null = null;
  private door: number | null = null;
  private readonly agents = new Map<string, readonly AgentKind[]>();
  /** Machines that answer, in a language about chats this daemon does not speak. */
  private readonly apart = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly partings: ((machineId: string) => Promise<void>)[] = [];

  set({ machines, gitIdentity, codeDoor }: MachineLinksConfig): void {
    const before = this.git;
    this.git = gitIdentity ?? null;
    const named = before === null && this.git !== null;
    this.door = codeDoor ?? null;
    for (const { session } of machines) {
      if (session !== null) {
        registerSecret(session, 'machine session');
      }
    }
    const first = !this.told;
    this.told = true;
    // The first word is news even when it names no machine: one may have been removed.
    if (
      first ||
      named ||
      JSON.stringify(this.links) !== JSON.stringify(machines)
    ) {
      this.links = machines;
      this.announce();
    }
  }

  gitIdentity(): GitIdentity | null {
    return this.git;
  }

  codeDoor(): number | null {
    return this.door;
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** What is to be said to a machine while it still can be: the user is about to take it out of Geniro. */
  beforeLeaving(say: (machineId: string) => Promise<void>): void {
    this.partings.push(say);
  }

  async part(machineId: string): Promise<void> {
    await Promise.all(this.partings.map((say) => say(machineId)));
  }

  all(): readonly MachineLink[] {
    return this.links.map((link) =>
      link.state === 'ready' && this.apart.has(link.id)
        ? { ...link, state: 'needs-update' }
        : link,
    );
  }

  /** The machines that answer, whether or not chats can be shared with them. */
  answering(): OpenLink[] {
    return this.links.flatMap((link) => opened(link) ?? []);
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
    const link = this.all().find(({ id }) => id === machineId);
    return link === undefined ? null : opened(link);
  }

  /** Why nothing can be started on the machine now, in words for the user; `passing` where it may again with no one acting. */
  problemOf(machineId: string): { words: string; passing: boolean } | null {
    const link = this.all().find(({ id }) => id === machineId);
    if (link === undefined) {
      return this.told
        ? {
            words: 'Its server is not in Settings → Machines any more',
            passing: false,
          }
        : null;
    }
    if (opened(link) !== null) {
      return null;
    }
    switch (link.state) {
      case 'needs-update':
        return { words: `${link.name} needs an update`, passing: false };
      case 'connecting':
        return { words: `Connecting to ${link.name}`, passing: true };
      default:
        return { words: `${link.name} does not answer`, passing: true };
    }
  }

  /** The machine, or the refusal that says why nothing can be asked of it; nothing was sent. */
  require(machineId: string, knownAs?: string): OpenLink {
    const open = this.open(machineId);
    if (open !== null) {
      return open;
    }
    const link = this.all().find(({ id }) => id === machineId);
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
          `Geniro on ${link.name} and Geniro here are of versions too far apart to share a chat. Update the older one`,
        )
      : unreachable(link.name);
  }

  /** The CLIs a machine said it has, or null when it speaks of chats in another format than this daemon. */
  setAgents(machineId: string, agents: readonly AgentKind[] | null): void {
    const known = agents ?? [];
    if (
      this.agents.get(machineId)?.join() === known.join() &&
      this.apart.has(machineId) === (agents === null)
    ) {
      return;
    }
    this.agents.set(machineId, known);
    if (agents === null) {
      this.apart.add(machineId);
    } else {
      this.apart.delete(machineId);
    }
    this.announce();
  }

  agentsOf(machineId: string): readonly AgentKind[] {
    return this.agents.get(machineId) ?? [];
  }

  places(): MachinePlaces {
    return {
      machines: this.all().map((link) => ({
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

function opened(link: MachineLink): OpenLink | null {
  return link.state === 'ready' && link.port !== null && link.session !== null
    ? { ...link, port: link.port, session: link.session }
    : null;
}

export function unreachable(name: string): ConflictException {
  return new ConflictException(
    'MACHINE_UNREACHABLE',
    `${name} is not answering. Nothing was sent or changed`,
  );
}
