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

/** A one-time code the user types on the page of a host of the code. */
export interface SignInCode {
  host: string;
  code: string;
  url: string;
  /** How long the host takes it. */
  minutes: number;
}

/** How a sign-in that needs the user's browser asks for it. */
export interface SignInAsk {
  readonly signal: AbortSignal;
  /** The hosts the machine lacks a sign-in to, for one that is made host by host. */
  readonly hosts: readonly string[];
  /** Ask the user even while the sign-in of this Mac still works. */
  readonly renew: boolean;
  /** Opens a page in the browser of this Mac. */
  open(url: string): Promise<void>;
  /** A program opens the page by itself: the user is told to look there, and can give it up. */
  waits(): void;
  /** Shows the code, for as long as it works. */
  code(code: SignInCode): void;
}

export type LoginOffer =
  | {
      kind: 'ready';
      /** Names what would be given. */
      mark: string;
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
  /** The Geniro whose sign-in this machine holds. */
  from: string | null;
  blocked: LoginBlock | null;
  /** Each host by itself, for a sign-in made host by host; null while none of them had the time to answer. */
  hosts?: HostReading[] | null;
}

export interface HostReading {
  host: string;
  standing: LoginStanding;
  mark: string | null;
  /** False while the host gives the machine no answer. */
  answers: boolean;
}

/**
 * What is to be done about one host for a machine.
 * - `in`: signed in, by what a Mac gave or on the machine itself.
 * - `give`: this Mac signs it in now, with no press; `isIn` while it still works by what was given before.
 * - `code`: only by a code typed for that machine.
 * - `ended`: it was signed in; `byCode` where only a code brings it back.
 * - `failed`: it did not come about, and is tried again on a press.
 */
export type HostStand =
  | { host: string; state: 'in'; by: 'this-mac' | 'other-mac' | 'server' }
  | { host: string; state: 'give'; isIn: boolean }
  | { host: string; state: 'code'; why: string }
  | { host: string; state: 'ended'; why: string; byCode: boolean }
  | { host: string; state: 'failed'; why: string };

/** What a Mac made for a machine and its host did not confirm as ended. */
export interface UnrevokedToken {
  id: string;
  host: string;
  /** As the host lists it. */
  name: string;
  url: string;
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

/** Whose sign-in it is, and where its owner ends one by hand: what is said when the vendor did not. */
export interface SignInVendor {
  /** What it signs in to, such as ChatGPT. */
  readonly account: string;
  readonly vendor: string;
  /** Null where the vendor names no address for it, and `endWhere` says it in words. */
  readonly endUrl: string | null;
  readonly endWhere: string;
}

/** `leaving`: taken back, and not wholly erased yet; nothing works by it any more. */
type Kept<Grant> =
  | {
      by: 'mac' | 'leaving';
      grant: Grant;
      /** The Geniro that gave it; null where it did not say. */
      from: string | null;
    }
  | { by: 'owner' };

/** How taking back what a Mac gave ended: `left` is still on this machine and is tried again by the next ask. */
export type LoginEnd = 'nothing' | 'ended' | 'unconfirmed' | 'left';

/** This machine was signed in on by its owner, and nothing given takes the place of that. */
export class OwnSignInError extends Error {
  constructor() {
    super('This server is signed in by itself.');
  }
}

/** The one who gives was let go since they last looked. */
export class NotAskedForError extends Error {
  constructor() {
    super('This server was taken out of Geniro meanwhile.');
  }
}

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
  /** One sign-in on the Mac serves every machine; else each is signed in to by itself, with a press for it. */
  abstract readonly everyServer: boolean;
  abstract readonly vendor: SignInVendor;
  protected abstract readonly grantSchema: z.ZodType<Grant>;
  /** What the CLI would go by before a sign-in on this machine, when the environment of the service still names it. */
  protected readonly outranking: readonly string[] = [];

  private kept: Kept<Grant> | null = null;
  /** Whatever changes what is kept, one after another. */
  private changes: Promise<unknown> = Promise.resolve();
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

  /** Whether this Mac has it at all, for one that takes no line of a setup where it has not. */
  isOnMac?(): Promise<boolean>;

  /** How each host stands with a machine, or null for a sign-in that is one whole. `mine`: it holds what this Mac gave, or nobody's. */
  async hostsOf(
    _machine: MachineRef,
    _reading: LoginReading,
    _mine: boolean,
  ): Promise<HostStand[] | null> {
    return null;
  }

  /** The user pressed Try again: what was given up on is tried once more. */
  tryAgain(_machine: MachineRef): void {}

  /** Ends what was made for machines that are not in the list any more, and what could not be ended before. */
  async tidy(_isGone: (machineId: string) => boolean): Promise<void> {}

  /** What is still to be ended, and was tried. */
  unrevoked(): readonly UnrevokedToken[] {
    return [];
  }

  /** Clears what a sign-in cut off by a crash left on this Mac. */
  async dropLeftovers(): Promise<void> {}

  /** What one machine is given. Asks the user through `ask` when it must. */
  abstract grant(machine: MachineRef, ask: SignInAsk): Promise<Grant>;

  /** A machine says that what `mark` names does not work any more. */
  async refused(_mark: string | null): Promise<void> {}

  /** What `grant` made reached no machine: ends it when it was for that one alone. */
  async discard(_grant: Grant): Promise<void> {}

  protected abstract markOf(grant: Grant): string | null;

  /** Takes it into use on this machine, before it is kept. */
  protected async settle(grant: Grant): Promise<Grant> {
    return grant;
  }

  /** Has a session that ends by itself last on. Never while it is taken back or replaced. */
  renew(): Promise<void> {
    return this.inOrder(() => this.lastOn());
  }

  protected async lastOn(): Promise<void> {}

  /** Tells the vendor to end it, where the vendor listens. */
  protected async revoke(_grant: Grant): Promise<void> {}

  /** Takes it out of whatever `settle` put it into on this machine. */
  protected async erase(_grant: Grant): Promise<void> {}

  /** Whether somebody signed in on this machine without Geniro. */
  protected async ownSignIn(): Promise<boolean> {
    return this.kept === null && (await this.works()) === true;
  }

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
      from?: unknown;
    } | null;
    if (stored?.by === 'owner') {
      this.kept = { by: 'owner' };
      return;
    }
    const grant = this.grantSchema.safeParse(stored?.grant);
    this.kept = grant.success
      ? {
          by: stored?.by === 'leaving' ? 'leaving' : 'mac',
          grant: grant.data,
          from: typeof stored?.from === 'string' ? stored.from : null,
        }
      : null;
  }

  /** Takes what a Mac gives, if it is still wanted when its turn comes. */
  accept(
    given: unknown,
    wanted: () => boolean = () => true,
    from: string | null = null,
  ): Promise<void> {
    const grant = this.grantSchema.parse(given);
    return this.inOrder(async () => {
      if (!wanted()) {
        throw new NotAskedForError();
      }
      if (this.kept?.by === 'owner' || (await this.ownSignIn())) {
        throw new OwnSignInError();
      }
      await this.keep(await this.settle(grant), from);
    });
  }

  async read(): Promise<LoginReading> {
    const blocked = await this.blockedBy();
    const works = await this.works();
    const own =
      this.kept?.by !== 'owner' && (await this.ownSignIn().catch(() => false));
    if (own) {
      return { standing: 'own', mark: null, from: null, blocked };
    }
    if (this.kept?.by === 'mac') {
      return {
        standing: works === false ? 'refused' : 'held',
        mark: this.markOf(this.kept.grant),
        from: this.kept.from,
        blocked,
      };
    }
    const standing =
      this.kept?.by !== 'owner' ? 'missing' : works === false ? 'ended' : 'own';
    return { standing, mark: null, from: null, blocked };
  }

  protected async blockedBy(): Promise<LoginBlock | null> {
    return null;
  }

  /** The owner signed in on this machine itself: what the Mac gave would outrank that. Answers how the end of that went. */
  async ownedHere(): Promise<LoginEnd> {
    if (!this.tools.windowless) {
      return 'nothing';
    }
    return this.inOrder(async () => {
      const end = await this.takeAway();
      this.kept = { by: 'owner' };
      await this.held.write(this.id, encoded(this.kept));
      return end;
    });
  }

  /** Revokes and erases what a Mac gave; a sign-in of the owner's stays. */
  forget(): Promise<LoginEnd> {
    return this.inOrder(() => this.takeAway());
  }

  private async takeAway(): Promise<LoginEnd> {
    try {
      // What could not be read at the start is there all the same.
      await (this.kept === null ? this.load() : undefined);
    } catch {
      return 'left';
    }
    if (this.kept === null || this.kept.by === 'owner') {
      return 'nothing';
    }
    const { grant, from } = this.kept;
    const leaving: Kept<Grant> = { by: 'leaving', grant, from };
    this.kept = leaving;
    const revoked = await this.revoke(grant).then(
      () => true,
      () => false,
    );
    try {
      await this.erase(grant);
      await this.held.delete(this.id);
    } catch {
      await this.held.write(this.id, encoded(leaving)).catch(() => undefined);
      return 'left';
    }
    this.kept = null;
    return revoked ? 'ended' : 'unconfirmed';
  }

  /** Variables no process of the CLI may take from the service here: how it is signed in is known better. */
  outranked(): readonly string[] {
    return this.kept === null ? [] : this.outranking;
  }

  launch(): LaunchExtras {
    return this.tools.windowless
      ? this.launchWith(this.grantHeld())
      : NO_EXTRAS;
  }

  /** The Geniro that gave what is held. */
  protected giver(): string | null {
    return this.kept === null || this.kept.by === 'owner'
      ? null
      : this.kept.from;
  }

  /** Puts the CLI it goes by on this machine, where Geniro has one to put there. */
  async equip(): Promise<void> {}

  /** What the Mac gave and this machine works by, else null. */
  grantHeld(): Grant | null {
    return this.kept?.by === 'mac' ? this.kept.grant : null;
  }

  /** The same, and what was taken back and is not wholly erased. */
  protected trace(): Grant | null {
    return this.kept === null || this.kept.by === 'owner'
      ? null
      : this.kept.grant;
  }

  /** `from`: who gave it; a sign-in renewed here stays theirs. */
  protected async keep(
    grant: Grant,
    from = this.kept === null || this.kept.by === 'owner'
      ? null
      : this.kept.from,
  ): Promise<void> {
    const kept: Kept<Grant> = { by: 'mac', grant, from };
    await this.held.write(this.id, encoded(kept));
    this.kept = kept;
  }

  protected inOrder<T>(change: () => Promise<T>): Promise<T> {
    const mine = this.changes.then(change);
    this.changes = mine.catch(() => undefined);
    return mine;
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
