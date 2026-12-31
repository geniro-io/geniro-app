import {
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConflictException } from '@packages/common';

import type { AgentKind } from '../../runs/runs.types';
import { keychainRefusal } from '../utils/keychain-refusal';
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
 * What was last learned of an account's login. `unreadable`: macOS would not
 * hand the saved one over. `unknown`: asked, and nobody could tell.
 */
export type AccountLogin =
  'signed-in' | 'signed-out' | 'unreadable' | 'unknown';

export interface AccountReading extends CliAccount {
  login: AccountLogin;
}

/** What macOS answered when asked for an account's saved login. */
export type SavedLoginAnswer = 'given' | 'missing' | 'refused';

/** Why the queue's own send waits: `unread` is an account nobody has asked about since the daemon started. */
export type SignInHold = 'unread' | 'signed-out' | 'unreadable';

/** What was learned of an account since an attempt to sign it in ended, which that outcome no longer answers for. */
export type SignInOvertaken = 'keychain' | 'signed-in';

export interface SavedLoginReader {
  /** Ask macOS about an account nothing is known of. */
  learn(agent: AgentKind, configDir: string | null): Promise<void>;
  /** Resolves once the check of the account's last refused turn has answered. */
  settled(agent: AgentKind, configDir: string | null): Promise<void>;
}

interface Held {
  account: CliAccount;
  login: AccountLogin;
  /** When the evidence was taken; older evidence never replaces it. */
  at: number;
  /** Learned from the app's own reading, so a reading without it drops it. */
  read: boolean;
  /** The app's reading took it back as signed in, and no turn has proved it since. */
  unproven: boolean;
  /**
   * A turn was refused right after such a reading: the CLI's status command
   * calls an expired login signed in, so it no longer frees this account.
   */
  statusDoubted: boolean;
  /** When it was last learned to work after a refusal, null when it never was. */
  backAt: number | null;
}

/** How long a queued message waits for the app's first reading before macOS alone is asked. */
export const FIRST_READING_WAIT_MS = 60_000;

/**
 * The one record of each account's login, which every screen's reason and the
 * queue read. It takes what a turn met, what a sign-in geniro ran did, what
 * macOS said of the saved login and what Electron main's reading of the CLIs
 * found, and the newest evidence wins. In memory only: until the first reading
 * after a start, an account is unread rather than working.
 */
@Injectable()
export class AccountSignIns implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly listeners = new Set<AccountSignInListener>();
  private readonly changeListeners = new Set<() => void>();
  private readonly lapseListeners = new Set<AccountSignInListener>();
  private readonly held = new Map<string, Held>();
  private savedLogins: SavedLoginReader | null = null;
  private givenByMac: (agent: AgentKind) => boolean = () => false;
  private readingLanded = false;
  private firstReadingTimer: ReturnType<typeof setTimeout> | null = null;

  onApplicationBootstrap(): void {
    this.firstReadingTimer = setTimeout(() => {
      this.update(() => {
        this.readingLanded = true;
      });
    }, FIRST_READING_WAIT_MS);
    this.firstReadingTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.firstReadingTimer !== null) {
      clearTimeout(this.firstReadingTimer);
    }
  }

  /** Set by `SavedLoginService`, which needs the adapters that need this record. */
  useSavedLogins(reader: SavedLoginReader): void {
    this.savedLogins = reader;
  }

  /**
   * Which CLIs of this machine work by a sign-in its owner's Mac gave. The CLI
   * itself knows nothing of it and calls the account signed out.
   */
  useGivenLogins(givenByMac: (agent: AgentKind) => boolean): void {
    this.givenByMac = givenByMac;
  }

  onSignedIn(listener: AccountSignInListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Told of every turn a CLI refused for its login. */
  onLapsed(listener: AccountSignInListener): () => void {
    this.lapseListeners.add(listener);
    return () => {
      this.lapseListeners.delete(listener);
    };
  }

  /** Told whenever an account's reason, or whether it holds the queue, changes. */
  onChanged(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  /** A server this Mac has chats on changed its own accounts: whoever listens asks again, and nothing is learned here. */
  tellChanged(): void {
    for (const listener of this.changeListeners) {
      listener();
    }
  }

  signedIn(agent: AgentKind, configDir: string | null): void {
    this.workedOn(agent, configDir);
    this.tellSignedIn({ agent, configDir });
  }

  /** A turn on this account failed for its login; the reason it had stands until the new check answers. */
  lapsedOn(agent: AgentKind, configDir: string | null): void {
    const known = this.held.get(accountKey(agent, configDir));
    this.learn(
      { agent, configDir },
      known?.login === 'unreadable' ? 'unreadable' : 'signed-out',
      Date.now(),
      known?.unproven === true || known?.statusDoubted === true,
    );
    for (const listener of this.lapseListeners) {
      listener(agent, configDir);
    }
  }

  /** A turn on this account completed, so its login works. */
  workedOn(agent: AgentKind, configDir: string | null): void {
    this.learn({ agent, configDir }, 'signed-in', Date.now());
  }

  /**
   * Electron main's reading of every account it can ask, begun at `at`. An
   * account it could not tell about keeps what was known, and one an earlier
   * reading named and this one does not is forgotten.
   */
  readAccounts(readings: readonly AccountReading[], at: number): void {
    const back: CliAccount[] = [];
    this.update(() => {
      this.readingLanded = true;
      const named = new Set<string>();
      for (const { agent, configDir, login: said } of readings) {
        const key = accountKey(agent, configDir);
        named.add(key);
        const known = this.held.get(key);
        const login =
          configDir === null && this.givenByMac(agent)
            ? known !== undefined && isRefused(known.login)
              ? known.login
              : 'signed-in'
            : said;
        if (
          known !== undefined &&
          (known.at > at ||
            (login === 'unknown' && known.login !== 'unknown') ||
            (login === 'signed-in' && known.statusDoubted))
        ) {
          continue;
        }
        const takenBack = login === 'signed-in' && isRefused(known?.login);
        if (takenBack) {
          back.push({ agent, configDir });
        }
        this.held.set(key, {
          account: { agent, configDir },
          login,
          at,
          read: true,
          unproven:
            takenBack || (login === 'signed-in' && known?.unproven === true),
          statusDoubted: false,
          backAt: backAtOf(known, login, at),
        });
      }
      for (const [key, { read, at: learnedAt }] of this.held) {
        if (read && learnedAt <= at && !named.has(key)) {
          this.held.delete(key);
        }
      }
    });
    for (const account of back) {
      this.tellSignedIn(account);
    }
  }

  /**
   * What macOS answered, asked at `at`. A login handed over again after a
   * refusal works as a sign-in does, unless a CLI has just turned it down
   * (`afterLapse`): claude keeps the item of an account that signed out.
   */
  noteSavedLogin(
    agent: AgentKind,
    configDir: string | null,
    answer: SavedLoginAnswer,
    { at, afterLapse = false }: { at: number; afterLapse?: boolean },
  ): void {
    const account = { agent, configDir };
    const known = this.held.get(accountKey(agent, configDir));
    if (known !== undefined && known.at > at) {
      return;
    }
    if (answer === 'refused') {
      this.learn(account, 'unreadable', at);
    } else if (known === undefined) {
      this.learn(account, 'unknown', at);
    } else if (known.login !== 'unreadable') {
      return;
    } else if (answer === 'given' && !afterLapse) {
      this.learn(account, 'signed-in', at);
      this.tellSignedIn(account);
    } else {
      this.learn(account, 'signed-out', at);
    }
  }

  /** Whether this account reads as signed out only because macOS refuses its saved login. */
  isUnreadable(agent: AgentKind, configDir: string | null): boolean {
    return this.held.get(accountKey(agent, configDir))?.login === 'unreadable';
  }

  /** {@link isUnreadable} once the check of the turn it just refused has answered. */
  async isUnreadableNow(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<boolean> {
    await this.savedLogins?.settled(agent, configDir);
    return this.isUnreadable(agent, configDir);
  }

  /**
   * What stands now in place of the outcome of a sign-in that ended at `since`:
   * macOS withholds the login, or the account works again.
   */
  overtaken(
    agent: AgentKind,
    configDir: string | null,
    since: number,
  ): SignInOvertaken | null {
    const known = this.held.get(accountKey(agent, configDir));
    if (known?.login === 'unreadable') {
      return 'keychain';
    }
    return known?.login === 'signed-in' &&
      known.backAt !== null &&
      known.backAt > since
      ? 'signed-in'
      : null;
  }

  /** What is known of each account, in the order asked. */
  knownOf(accounts: readonly CliAccount[]): AccountReading[] {
    return accounts.map(({ agent, configDir }) => ({
      agent,
      configDir,
      login: this.held.get(accountKey(agent, configDir))?.login ?? 'unknown',
    }));
  }

  /** Every account known signed out now, whatever the reason. */
  signedOut(): CliAccount[] {
    return [...this.held.values()]
      .filter(({ login }) => isRefused(login))
      .map(({ account }) => account);
  }

  /** Whether this account is known signed out now, whatever the reason. */
  isSignedOut(agent: AgentKind, configDir: string | null): boolean {
    return isRefused(this.held.get(accountKey(agent, configDir))?.login);
  }

  /** Whether this account is known signed in now. */
  isSignedIn(agent: AgentKind, configDir: string | null): boolean {
    return this.held.get(accountKey(agent, configDir))?.login === 'signed-in';
  }

  /** Why a queued message must not start a turn on this account, or null when it may. */
  async holdOf(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<SignInHold | null> {
    const key = accountKey(agent, configDir);
    if (this.readingLanded && !this.held.has(key)) {
      await this.savedLogins?.learn(agent, configDir);
    }
    const login = this.held.get(key)?.login;
    if (login === 'signed-out' || login === 'unreadable') {
      return login;
    }
    return login === undefined && !this.readingLanded ? 'unread' : null;
  }

  private learn(
    account: CliAccount,
    login: AccountLogin,
    at: number,
    statusDoubted = false,
  ): void {
    const key = accountKey(account.agent, account.configDir);
    this.update(() => {
      this.held.set(key, {
        account,
        login,
        at,
        read: false,
        unproven: false,
        statusDoubted,
        backAt: backAtOf(this.held.get(key), login, at),
      });
    });
  }

  private tellSignedIn({ agent, configDir }: CliAccount): void {
    for (const listener of this.listeners) {
      listener(agent, configDir);
    }
  }

  private update(change: () => void): void {
    const before = this.standing();
    change();
    if (this.standing() !== before) {
      for (const listener of this.changeListeners) {
        listener();
      }
    }
  }

  /** What a listener can see: every account held back and why, and which are free while the rest are unread. */
  private standing(): string {
    return JSON.stringify([
      this.readingLanded,
      [...this.held]
        .filter(([, { login }]) => isRefused(login) || !this.readingLanded)
        .map(([key, { login }]) => [key, isRefused(login) ? login : 'free'])
        .sort(),
    ]);
  }
}

function backAtOf(
  known: Held | undefined,
  login: AccountLogin,
  at: number,
): number | null {
  if (login !== 'signed-in') {
    return null;
  }
  return isRefused(known?.login) ? at : (known?.backAt ?? null);
}

function isRefused(login: AccountLogin | undefined): boolean {
  return login === 'signed-out' || login === 'unreadable';
}

/** The refusal of a queued message whose turn could only meet "not logged in". */
export function awaitsSignIn(
  hold: SignInHold,
  agentName: string,
): ConflictException {
  const why: Record<SignInHold, string> = {
    unread: `Geniro is still checking whether ${agentName} is signed in — your message goes out once it is signed in`,
    'signed-out': `${agentName} is not signed in — your message goes out once you sign in`,
    unreadable: `${keychainRefusal(agentName)} Your message goes out once you press Check again and it works.`,
  };
  return new ConflictException('RUN_AWAITS_SIGN_IN', why[hold]);
}

function accountKey(agent: AgentKind, configDir: string | null): string {
  return effectiveAccountKey(agent, configDir, null, null) ?? agent;
}
