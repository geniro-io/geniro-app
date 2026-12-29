import { Injectable } from '@nestjs/common';

import type { TriggerPort, TriggerSource } from '../triggers.types';

/** The sources set up on this Mac, out of reach for a while included; a source's own module registers its port. */
@Injectable()
export class TriggerPorts {
  private readonly ports = new Map<TriggerSource, TriggerPort>();
  private readonly listeners = new Set<(source: TriggerSource) => void>();

  open(port: TriggerPort): void {
    this.ports.set(port.source, port);
  }

  /** The source answers again: what waited for it can go out. */
  cameBack(source: TriggerSource): void {
    for (const listener of this.listeners) {
      listener(source);
    }
  }

  close(source: TriggerSource): void {
    this.ports.delete(source);
  }

  of(source: TriggerSource): TriggerPort | null {
    return this.ports.get(source) ?? null;
  }

  get listening(): boolean {
    return this.ports.size > 0;
  }

  onBack(listener: (source: TriggerSource) => void): void {
    this.listeners.add(listener);
  }
}
