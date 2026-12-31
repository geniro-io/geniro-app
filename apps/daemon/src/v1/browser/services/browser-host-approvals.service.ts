import { Injectable } from '@nestjs/common';

import type { BrowserOp } from '../browser.types';

interface RunApprovals {
  hosts: Set<string>;
  all: boolean;
}

/** What the user let each chat's agents open in the in-app browser, in memory only. */
@Injectable()
export class BrowserHostApprovals {
  private readonly byRun = new Map<string, RunApprovals>();

  allows(runId: string, host: string): boolean {
    return this.byRun.get(runId)?.hosts.has(host.toLowerCase()) ?? false;
  }

  allowsAll(runId: string): boolean {
    return this.byRun.get(runId)?.all ?? false;
  }

  /** Answers how to take back what this call alone added. */
  approve(runId: string, host: string): () => void {
    const { hosts } = this.entry(runId);
    const name = host.toLowerCase();
    if (hosts.has(name)) {
      return () => undefined;
    }
    hosts.add(name);
    return () => hosts.delete(name);
  }

  /** Answers how to take back what this call alone added. */
  approveAll(runId: string): () => void {
    const entry = this.entry(runId);
    const was = entry.all;
    entry.all = true;
    return () => {
      entry.all = was;
    };
  }

  /** The host an operation leads to that the user is still to be asked about; `every` when its agent needs no asking. */
  unasked(runId: string, op: BrowserOp, every: boolean): string | null {
    const host =
      op.kind === 'open' || op.kind === 'navigate' ? webHostOf(op.url) : null;
    return host === null ||
      every ||
      this.allowsAll(runId) ||
      this.allows(runId, host)
      ? null
      : host;
  }

  /** The hosts pages may lead to by themselves; null for every one. */
  allowed(runId: string, every: boolean): string[] | null {
    return every || this.allowsAll(runId) ? null : this.hosts(runId);
  }

  hosts(runId: string): string[] {
    return [...(this.byRun.get(runId)?.hosts ?? [])];
  }

  forget(runId: string): void {
    this.byRun.delete(runId);
  }

  private entry(runId: string): RunApprovals {
    let entry = this.byRun.get(runId);
    if (!entry) {
      entry = { hosts: new Set(), all: false };
      this.byRun.set(runId, entry);
    }
    return entry;
  }
}

/** Null for what is no web address. */
export function webHostOf(url: string): string | null {
  try {
    const { protocol, hostname } = new URL(url);
    return ['http:', 'https:'].includes(protocol) && hostname !== ''
      ? hostname
      : null;
  } catch {
    return null;
  }
}
