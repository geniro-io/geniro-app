import { Injectable } from '@nestjs/common';

import type { BrowserOp } from '../browser.types';

/** By which cards each stands: a card that is taken back leaves what another opened. */
interface RunApprovals {
  hosts: Map<string, Set<string>>;
  all: Set<string>;
}

/** Said by none of the user's cards of another machine. */
const HERE = '';

/** What the user let each chat's agents open in the in-app browser, in memory only. */
@Injectable()
export class BrowserHostApprovals {
  private readonly byRun = new Map<string, RunApprovals>();

  allows(runId: string, host: string): boolean {
    return this.byRun.get(runId)?.hosts.has(host.toLowerCase()) ?? false;
  }

  allowsAll(runId: string): boolean {
    return (this.byRun.get(runId)?.all.size ?? 0) > 0;
  }

  /** Answers how to take back what this call alone added. */
  approve(runId: string, host: string, card = HERE): () => void {
    const { hosts } = this.entry(runId);
    const name = host.toLowerCase();
    const by = hosts.get(name) ?? new Set();
    hosts.set(name, by);
    return addedTo(by, card, () => {
      if (by.size === 0) {
        hosts.delete(name);
      }
    });
  }

  /** Answers how to take back what this call alone added. */
  approveAll(runId: string, card = HERE): () => void {
    return addedTo(this.entry(runId).all, card);
  }

  /** The user's last word on the card was no. */
  deny(runId: string, card: string): void {
    const entry = this.byRun.get(runId);
    entry?.all.delete(card);
    for (const [host, by] of entry?.hosts ?? []) {
      if (by.delete(card) && by.size === 0) {
        entry?.hosts.delete(host);
      }
    }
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
    return [...(this.byRun.get(runId)?.hosts.keys() ?? [])];
  }

  forget(runId: string): void {
    this.byRun.delete(runId);
  }

  private entry(runId: string): RunApprovals {
    let entry = this.byRun.get(runId);
    if (!entry) {
      entry = { hosts: new Map(), all: new Set() };
      this.byRun.set(runId, entry);
    }
    return entry;
  }
}

function addedTo(
  cards: Set<string>,
  card: string,
  after: () => void = () => undefined,
): () => void {
  if (cards.has(card)) {
    return () => undefined;
  }
  cards.add(card);
  return () => {
    cards.delete(card);
    after();
  };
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
