import { createHash } from 'node:crypto';

import type { z } from 'zod';

import type { SecretStore } from '../../agents/utils/keychain-store';
import {
  openSecretStore,
  type SecretsPlace,
} from '../../agents/utils/secret-file-store';

/** Which machine a sign-in is for. Neither word tells its owner's name or address. */
export interface MachineRef {
  readonly id: string;
  readonly geniroId: string;
}

/** How a sign-in that needs the user's browser asks for it. */
export interface SignInAsk {
  readonly signal: AbortSignal;
  /** Ask the user even while the sign-in of this Mac still works. */
  readonly renew: boolean;
  /** Opens a page in the browser of this Mac. */
  open(url: string): Promise<void>;
  /** The page a program opened by itself, for the browser that did not come up. */
  show(url: string): void;
}

export type LoginOffer =
  | {
      kind: 'ready';
      /** Names what would be given; null when each machine gets one of its own. */
      mark: string | null;
      /** When it ends, for a sign-in that has to be renewed by the user. */
      until: string | null;
    }
  | { kind: 'ask'; button: string; why: string | null }
  | { kind: 'unavailable'; reason: string; fix: string | null };

/**
 * - `missing`: nobody signed in there.
 * - `held`: it works by what this Mac gave.
 * - `refused`: what this Mac gave does not work any more.
 * - `own`: signed in there by itself; nothing is given to it.
 * - `ended`: it was, by the user's choice, and that sign-in ended.
 */
export type LoginStanding = 'missing' | 'held' | 'refused' | 'own' | 'ended';

/** What a machine lacks for a sign-in, and the command that brings it. */
export interface LoginBlock {
  reason: string;
  fix: string | null;
}

export interface LoginReading {
  standing: LoginStanding;
  mark: string | null;
  blocked: LoginBlock | null;
}

export interface LaunchExtras {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export const NO_EXTRAS: LaunchExtras = { args: [], env: {} };

/** The vendor said no, and asking again changes nothing: the words are for the user. */
export class LoginNotAllowedError extends Error {}

/** What a login needs of the Geniro it runs in. */
export interface MachineLoginTools {
  readonly place: SecretsPlace;
  /** This Geniro is a machine with no window: it holds what a Mac gives. A Mac only gives. */
  readonly windowless: boolean;
}

type Kept<Grant> = { by: 'mac'; grant: Grant } | { by: 'owner' };

/** Where a machine keeps what it was given, and a Mac what it gives: two services, so neither is taken for the other. */
export const HELD_LOGIN_SERVICE = 'geniro.held-login';
const GIVEN_LOGIN_SERVICE = 'geniro.login';

/**
 * One sign-in made on the user's Mac and handed to every machine. The same
 * class runs on both ends: `offer` and `grant` on the Mac, the rest on the
 * machine, where alone `launch` adds anything to a process.
 */
export abstract class MachineLogin<Grant> {
  abstract readonly id: string;
  /** What the user signs in to. */
  abstract readonly title: string;
  /** What a machine cannot do with it that a sign-in of its own can, or null. */
  abstract readonly lacks: string | null;
  protected abstract readonly grantSchema: z.ZodType<Grant>;

  private kept: Kept<Grant> | null = null;
  private readonly held: SecretStore;
  protected readonly given: SecretStore;

  constructor(
    protected readonly tools: MachineLoginTools,
    /** Whether the account of this machine works, as far as is known. */
    private readonly works: () => Promise<boolean | null>,
  ) {
    this.held = loginStore(tools.place, HELD_LOGIN_SERVICE);
    this.given = loginStore(tools.place, GIVEN_LOGIN_SERVICE);
  }

  /** What this Mac could give now, without asking anybody anything. */
  abstract offer(): Promise<LoginOffer>;

  /** What one machine is given. Asks the user through `ask` when it must. */
  abstract grant(machine: MachineRef, ask: SignInAsk): Promise<Grant>;

  /** A machine says that what `mark` names does not work any more. */
  async refused(_mark: string | null): Promise<void> {}

  protected abstract markOf(grant: Grant): string | null;

  /** Takes it into use on this machine, before it is kept. */
  protected async settle(grant: Grant): Promise<Grant> {
    return grant;
  }

  /** Has a session that ends by itself last on; most last as they are. */
  async renew(): Promise<void> {}

  /** Tells the vendor to end it, where the vendor listens. */
  protected async revoke(_grant: Grant): Promise<void> {}

  /** What a process of the default account starts with. */
  protected launchWith(_grant: Grant | null): LaunchExtras {
    return NO_EXTRAS;
  }

  async load(): Promise<void> {
    if (!this.tools.windowless) {
      return;
    }
    const stored = decoded(await this.held.read(this.id)) as {
      by?: unknown;
      grant?: unknown;
    } | null;
    if (stored?.by === 'owner') {
      this.kept = { by: 'owner' };
      return;
    }
    const grant = this.grantSchema.safeParse(stored?.grant);
    this.kept = grant.success ? { by: 'mac', grant: grant.data } : null;
  }

  async accept(given: unknown): Promise<void> {
    await this.keep(await this.settle(this.grantSchema.parse(given)));
  }

  async read(): Promise<LoginReading> {
    const blocked = await this.blockedBy();
    const works = await this.works();
    if (this.kept?.by === 'mac') {
      return {
        standing: works === false ? 'refused' : 'held',
        mark: this.markOf(this.kept.grant),
        blocked,
      };
    }
    const standing =
      this.kept?.by === 'owner'
        ? works === false
          ? 'ended'
          : 'own'
        : works === true
          ? 'own'
          : 'missing';
    return { standing, mark: null, blocked };
  }

  protected async blockedBy(): Promise<LoginBlock | null> {
    return null;
  }

  /** The owner signed in on this machine itself: what the Mac gave would outrank that. */
  async ownedHere(): Promise<void> {
    if (!this.tools.windowless) {
      return;
    }
    await this.forget();
    this.kept = { by: 'owner' };
    await this.held.write(this.id, encoded(this.kept));
  }

  /** Revokes and erases it. False when the vendor did not confirm: it is erased here all the same. */
  async forget(): Promise<boolean> {
    const { kept } = this;
    this.kept = null;
    const revoked =
      kept?.by !== 'mac' ||
      (await this.revoke(kept.grant).then(
        () => true,
        () => false,
      ));
    await this.held.delete(this.id);
    return revoked;
  }

  launch(): LaunchExtras {
    return this.tools.windowless
      ? this.launchWith(this.grantHeld())
      : NO_EXTRAS;
  }

  /** What the Mac gave and this machine works by, else null. */
  grantHeld(): Grant | null {
    return this.kept?.by === 'mac' ? this.kept.grant : null;
  }

  protected async keep(grant: Grant): Promise<void> {
    const kept: Kept<Grant> = { by: 'mac', grant };
    await this.held.write(this.id, encoded(kept));
    this.kept = kept;
  }
}

/** A name for a secret that does not tell it. */
export function markOfSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex').slice(0, 16);
}

export function encoded(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function decoded(value: string | null): unknown {
  if (value === null) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function loginStore(place: SecretsPlace, service: string): SecretStore {
  return openSecretStore(place, {
    service,
    what: 'sign-in for machines',
    code: 'LOGIN_KEYCHAIN',
    accountName: 'sign-in id',
    account: /^[a-z][a-z-]{1,30}$/,
    value: /^[A-Za-z0-9_-]+$/,
  });
}
