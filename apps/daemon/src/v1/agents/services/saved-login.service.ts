import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import type { ManagedCommandResult } from '../utils/managed-command';
import {
  AccountSignIns,
  type SavedLoginAnswer,
  type SavedLoginReader,
} from './account-sign-ins.service';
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
 * over its saved login from one that has none. Asked when a turn is refused
 * for its login, before a queued message starts a turn on an account nothing is
 * known of, and on the user's Re-check, never polled; only the exit status is read.
 */
@Injectable()
export class SavedLoginService
  implements SavedLoginReader, OnModuleInit, OnModuleDestroy
{
  /** The newest check under way for each account, shared by whoever asks meanwhile. */
  private readonly checks = new Map<string, Promise<void>>();
  private stop: (() => void) | null = null;

  constructor(
    private readonly signIns: AccountSignIns,
    private readonly adapters: AgentAdapterRegistry,
    @Inject(SAVED_LOGIN_RUNNER) private readonly run: SavedLoginRunner,
  ) {}

  onModuleInit(): void {
    this.signIns.useSavedLogins(this);
    this.stop = this.signIns.onLapsed((agent, configDir) => {
      void this.startCheck(agent, configDir, true);
    });
  }

  onModuleDestroy(): void {
    this.stop?.();
  }

  /** Whether macOS refuses the account's saved login now; every client learns the answer. */
  async recheck(agent: AgentKind, configDir: string | null): Promise<boolean> {
    await this.learn(agent, configDir);
    return this.signIns.isUnreadable(agent, configDir);
  }

  learn(agent: AgentKind, configDir: string | null): Promise<void> {
    return (
      this.checks.get(accountKey(agent, configDir)) ??
      this.startCheck(agent, configDir, false)
    );
  }

  async settled(agent: AgentKind, configDir: string | null): Promise<void> {
    await this.checks.get(accountKey(agent, configDir));
  }

  private startCheck(
    agent: AgentKind,
    configDir: string | null,
    afterLapse: boolean,
  ): Promise<void> {
    const key = accountKey(agent, configDir);
    const at = Date.now();
    const check = this.ask(agent, configDir)
      .then((answer) => {
        this.signIns.noteSavedLogin(agent, configDir, answer, {
          at,
          afterLapse,
        });
      })
      .finally(() => {
        if (this.checks.get(key) === check) {
          this.checks.delete(key);
        }
      });
    this.checks.set(key, check);
    return check;
  }

  private async ask(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<SavedLoginAnswer> {
    const item = this.adapters.for(agent).savedLoginItem(configDir);
    if (item === null || this.run === null) {
      return 'missing';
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
    if (result.spawnError !== undefined || result.code === ITEM_NOT_FOUND) {
      return 'missing';
    }
    return result.code === 0 ? 'given' : 'refused';
  }
}
