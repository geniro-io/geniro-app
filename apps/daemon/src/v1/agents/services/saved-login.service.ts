import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import type { ManagedCommandResult } from '../utils/managed-command';
import { AccountSignIns } from './account-sign-ins.service';
import { AgentAdapterRegistry } from './agent-adapter.registry';

export const SAVED_LOGIN_RUNNER = Symbol('SAVED_LOGIN_RUNNER');

/** Runs macOS's `security` with its stdout thrown away, or null where there is no Keychain. */
export type SavedLoginRunner =
  | ((command: {
      label: string;
      args: string[];
      timeoutMs: number;
    }) => Promise<ManagedCommandResult>)
  | null;

const READ_TIMEOUT_MS = 5_000;
/** `security`'s exit status for "no such item". */
const ITEM_NOT_FOUND = 44;

function accountKey(agent: AgentKind, configDir: string | null): string {
  return `${agent}\u0000${configDir ?? ''}`;
}

/**
 * Tells an account whose CLI says "not logged in" because macOS would not hand
 * over its saved login from one that has none. Asked once when an account
 * becomes known signed out and on the user's Re-check, never polled; only
 * the exit status is read.
 */
@Injectable()
export class SavedLoginService implements OnModuleInit, OnModuleDestroy {
  /** Accounts asked about since they became known signed out. */
  private asked = new Set<string>();
  /** The check under way for each account, shared by whoever asks meanwhile. */
  private readonly checks = new Map<string, Promise<boolean>>();
  private stop: (() => void) | null = null;

  constructor(
    private readonly signIns: AccountSignIns,
    private readonly adapters: AgentAdapterRegistry,
    @Inject(SAVED_LOGIN_RUNNER) private readonly run: SavedLoginRunner,
  ) {}

  onModuleInit(): void {
    this.stop = this.signIns.onChanged(() => this.askAboutNew());
  }

  onModuleDestroy(): void {
    this.stop?.();
  }

  /** Whether macOS refuses the account's saved login now; every client learns the answer. */
  recheck(agent: AgentKind, configDir: string | null): Promise<boolean> {
    const key = accountKey(agent, configDir);
    const underWay = this.checks.get(key);
    if (underWay !== undefined) {
      return underWay;
    }
    const check = this.check(agent, configDir).finally(() =>
      this.checks.delete(key),
    );
    this.checks.set(key, check);
    return check;
  }

  private async check(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<boolean> {
    const unreadable = await this.unreadable(agent, configDir);
    this.signIns.noteUnreadable(agent, configDir, unreadable);
    return unreadable;
  }

  private askAboutNew(): void {
    const signedOut = this.signIns.signedOut();
    const keys = new Set<string>();
    for (const { agent, configDir } of signedOut) {
      const key = accountKey(agent, configDir);
      keys.add(key);
      if (!this.asked.has(key)) {
        void this.recheck(agent, configDir);
      }
    }
    this.asked = keys;
  }

  private async unreadable(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<boolean> {
    const item = this.adapters.for(agent).savedLoginItem(configDir);
    if (item === null || this.run === null) {
      return false;
    }
    const result = await this.run({
      label: 'auth:saved-login',
      args: [
        'find-generic-password',
        '-a',
        item.account,
        '-w',
        '-s',
        item.service,
      ],
      timeoutMs: READ_TIMEOUT_MS,
    });
    return (
      result.spawnError === undefined &&
      result.code !== 0 &&
      result.code !== ITEM_NOT_FOUND
    );
  }
}
