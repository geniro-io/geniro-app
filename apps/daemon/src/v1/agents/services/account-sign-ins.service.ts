import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import type { AgentKind } from '../../runs/runs.types';
import { effectiveAccountKey } from '../utils/plan-limits-ledger';

/** Told of a completed account sign-in: the CLI and the profile it signed in. */
export type AccountSignInListener = (
  agent: AgentKind,
  configDir: string | null,
) => void;

/** An agent CLI account — the CLI and the profile folder it keeps its login in. */
export interface CliAccount {
  agent: AgentKind;
  configDir: string | null;
}

/**
 * Account sign-ins: the ones geniro ran itself, which every keeper of a
 * verdict on an account's login hears, and which accounts are known signed out
 * right now — from a turn its CLI refused for a lapsed login, or from the
 * desktop window's reading of each profile's login. In memory only: after a
 * restart the window's next reading says again what is signed out.
 */
@Injectable()
export class AccountSignIns {
  private readonly listeners = new Set<AccountSignInListener>();
  private readonly changeListeners = new Set<() => void>();
  private readonly lapsed = new Map<string, CliAccount>();
  private probed = new Map<string, CliAccount>();
  /** Known signed out only because macOS would not hand over the saved login. */
  private readonly unreadable = new Set<string>();

  onSignedIn(listener: AccountSignInListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Told whenever what {@link signedOut} or {@link isUnreadable} answers changes. */
  onChanged(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  signedIn(agent: AgentKind, configDir: string | null): void {
    this.workedOn(agent, configDir);
    for (const listener of this.listeners) {
      listener(agent, configDir);
    }
  }

  /** A turn on this account failed because its login lapsed. */
  lapsedOn(agent: AgentKind, configDir: string | null): void {
    const key = accountKey(agent, configDir);
    if (this.lapsed.has(key)) {
      return;
    }
    this.lapsed.set(key, { agent, configDir });
    this.announce();
  }

  /** A turn on this account completed, so its login works. */
  workedOn(agent: AgentKind, configDir: string | null): void {
    const key = accountKey(agent, configDir);
    const lapsed = this.lapsed.delete(key);
    const probed = this.probed.delete(key);
    this.unreadable.delete(key);
    if (lapsed || probed) {
      this.announce();
    }
  }

  /**
   * The desktop window's reading of every profile's login: the accounts it
   * found signed out replace the last reading, and an account it could not ask
   * right now keeps what the last reading said of it.
   */
  probedAccounts(
    signedOut: readonly CliAccount[],
    unsettled: readonly CliAccount[],
  ): void {
    const next = new Map<string, CliAccount>();
    for (const account of signedOut) {
      next.set(accountKey(account.agent, account.configDir), account);
    }
    for (const account of unsettled) {
      const key = accountKey(account.agent, account.configDir);
      const held = this.probed.get(key);
      if (held !== undefined) {
        next.set(key, held);
      }
    }
    const changed =
      next.size !== this.probed.size ||
      [...next.keys()].some((key) => !this.probed.has(key));
    this.probed = next;
    for (const key of this.unreadable) {
      if (!this.lapsed.has(key) && !next.has(key)) {
        this.unreadable.delete(key);
      }
    }
    if (changed) {
      this.announce();
    }
  }

  /**
   * Whether macOS refuses this account's saved login. A login it hands over
   * again works as a sign-in does: the CLI lacked nothing else.
   */
  noteUnreadable(
    agent: AgentKind,
    configDir: string | null,
    unreadable: boolean,
  ): void {
    const key = accountKey(agent, configDir);
    if (this.unreadable.has(key) === unreadable) {
      return;
    }
    if (!unreadable) {
      this.signedIn(agent, configDir);
    } else if (this.isSignedOut(agent, configDir)) {
      this.unreadable.add(key);
      this.announce();
    }
  }

  /** Whether this account reads as signed out only because macOS refuses its saved login. */
  isUnreadable(agent: AgentKind, configDir: string | null): boolean {
    return this.unreadable.has(accountKey(agent, configDir));
  }

  /** Every account known signed out now. */
  signedOut(): CliAccount[] {
    const byKey = new Map<string, CliAccount>([...this.probed, ...this.lapsed]);
    return [...byKey.values()];
  }

  /** Whether this account is known signed out now. */
  isSignedOut(agent: AgentKind, configDir: string | null): boolean {
    const key = accountKey(agent, configDir);
    return this.lapsed.has(key) || this.probed.has(key);
  }

  private announce(): void {
    for (const listener of this.changeListeners) {
      listener();
    }
  }
}

/** The refusal of a queued message whose turn would only meet "not logged in". */
export function awaitsSignIn(): ConflictException {
  return new ConflictException(
    'RUN_AWAITS_SIGN_IN',
    'the agent needs a working sign-in — your message goes out once it has one',
  );
}

function accountKey(agent: AgentKind, configDir: string | null): string {
  return effectiveAccountKey(agent, configDir, null, null) ?? agent;
}
