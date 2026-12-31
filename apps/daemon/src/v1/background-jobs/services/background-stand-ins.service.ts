import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import {
  type BackgroundAccount,
  type BackgroundModelChoice,
  BackgroundModelChoiceSchema,
  type BackgroundStandIn,
} from '../background-jobs.types';
import { BackgroundStandInDao } from '../dao/background-stand-in.dao';
import {
  accountIdOf,
  BackgroundAccountsService,
} from './background-accounts.service';

/** How long a stand-in lasts for a limit whose reset nobody named. */
export const STAND_IN_FALLBACK_MS = 24 * 60 * 60_000;
/** Node fires a longer timer at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/**
 * The accounts the user put in place of held ones: every later background
 * request of a held account follows, until its limit resets or it is signed in
 * again. Only a press makes one. Kept in the database, read from memory.
 */
@Injectable()
export class BackgroundStandInsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(BackgroundStandInsService.name);
  private readonly held = new Map<string, BackgroundStandIn>();
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly rows: BackgroundStandInDao,
    private readonly accounts: BackgroundAccountsService,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const row of await this.rows.listAll(this.em.fork())) {
      const choice = BackgroundModelChoiceSchema.safeParse(
        JSON.parse(row.choice),
      );
      if (choice.success) {
        this.held.set(row.id, {
          account: { agentKind: row.agentKind, configDir: row.configDir },
          choice: choice.data,
          until: row.until?.toISOString() ?? null,
        });
      }
    }
    this.accounts.onChanged(() => this.review());
    this.review();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
  }

  onChanged(listener: () => void): void {
    this.listeners.add(listener);
  }

  list(): BackgroundStandIn[] {
    return [...this.held.values()].filter((entry) => !this.ended(entry));
  }

  of(account: BackgroundAccount): BackgroundStandIn | null {
    const entry = this.held.get(accountIdOf(account));
    return entry === undefined || this.ended(entry) ? null : entry;
  }

  /** An account put in another's place runs itself from then on: its own stand-in ends. */
  async set(entry: BackgroundStandIn): Promise<void> {
    const id = accountIdOf(entry.account);
    if (accountIdOf(entry.choice) !== id) {
      await this.clear(entry.choice);
    }
    await this.rows.put(
      {
        id,
        agentKind: entry.account.agentKind,
        configDir: entry.account.configDir,
        choice: JSON.stringify(entry.choice),
        until: entry.until === null ? null : new Date(entry.until),
      },
      this.em.fork(),
    );
    this.held.set(id, entry);
    this.schedule();
    this.announce();
  }

  async clear(account: BackgroundAccount): Promise<void> {
    const id = accountIdOf(account);
    if (this.held.has(id)) {
      await this.rows.drop([id], this.em.fork());
      this.held.delete(id);
      this.schedule();
      this.announce();
    }
  }

  /**
   * `choice` with the account the user put in its account's place. Another
   * account of the same CLI keeps the request's own model; another CLI, or
   * another model on the same account, replaces the whole choice, and only
   * where `whole` lets it. With it the stand-in that had the last word.
   */
  follow<T extends { agentKind: AgentKind; configDir: string | null }>(
    choice: T,
    whole: (choice: BackgroundModelChoice) => T | null,
  ): { choice: T; standIn: BackgroundStandIn | null } {
    const seen = new Set<string>();
    let current = choice;
    let standIn: BackgroundStandIn | null = null;
    for (;;) {
      const id = accountIdOf(current);
      const entry = seen.has(id) ? null : this.of(current);
      if (entry === null) {
        return { choice: current, standIn };
      }
      seen.add(id);
      if (
        entry.choice.agentKind === current.agentKind &&
        accountIdOf(entry.choice) !== id
      ) {
        current = { ...current, configDir: entry.choice.configDir };
        standIn = entry;
        continue;
      }
      const replaced = whole(entry.choice);
      if (replaced === null) {
        return { choice: current, standIn };
      }
      current = replaced;
      standIn = entry;
    }
  }

  private ended({ account, until }: BackgroundStandIn): boolean {
    return until === null
      ? this.accounts.isSignedIn(account)
      : Date.parse(until) <= Date.now();
  }

  /** Drop what has ended, and look again when the next one does. */
  private review(): void {
    const over = [...this.held].filter(([, entry]) => this.ended(entry));
    for (const [id] of over) {
      this.held.delete(id);
    }
    this.schedule();
    if (over.length > 0) {
      void this.rows
        .drop(
          over.map(([id]) => id),
          this.em.fork(),
        )
        .catch((err: unknown) => {
          this.logger.warn(`ended stand-ins not dropped: ${String(err)}`);
        });
      this.announce();
    }
  }

  private schedule(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const ends = [...this.held.values()].flatMap(({ until }) =>
      until === null ? [] : [Date.parse(until)],
    );
    if (ends.length > 0) {
      this.timer = setTimeout(
        () => this.review(),
        Math.min(Math.max(Math.min(...ends) - Date.now(), 0), LONGEST_TIMER_MS),
      );
      this.timer.unref();
    }
  }

  private announce(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
