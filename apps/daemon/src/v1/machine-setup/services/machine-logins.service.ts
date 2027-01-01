import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import { environment } from '../../../environments';
import { AccountChanges } from '../../agents/services/account-changes.service';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { isInstalled } from '../../agents/utils/installed-agent';
import { CliAuthService } from '../../auth/services/cli-auth.service';
import { HomeStores } from '../../machine-sync/services/home-stores.service';
import {
  MachineLogin,
  NotAskedForError,
  OwnSignInError,
} from '../../machines/adapters/machine-login';
import type { AgentKind } from '../../runs/runs.types';
import type {
  LoginsForgotten,
  LoginsThere,
  UnendedSignInsThere,
} from '../machine-setup.types';
import { UnendedSignIns } from './unended-sign-ins.service';

/** The sign-ins to the hosts of the code, in the order they are shown. */
export const CODE_HOST_LOGINS = Symbol('CODE_HOST_LOGINS');
/** Refused: the machine is signed in by itself. */
export const OWN_SIGN_IN_CODE = 'LOGIN_OWN';

/** A sign-in machines share, or an agent that has none and why. */
export type KnownLogin =
  | { agent: AgentKind | null; login: MachineLogin<unknown> }
  | { agent: AgentKind; login: null; title: string; reason: string };

/**
 * Every sign-in there is to share, and the machine's side of them: what the
 * owner's Mac gave is taken, put to use and forgotten here. A Mac takes none.
 */
@Injectable()
export class MachineLogins implements OnApplicationBootstrap {
  private readonly logger = new Logger(MachineLogins.name);
  /** Named by whoever gives a sign-in, and new each time all are taken back: what was on its way then comes too late. */
  private term = randomUUID();

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    private readonly signIns: AccountSignIns,
    private readonly changes: AccountChanges,
    private readonly auth: CliAuthService,
    @Inject(CODE_HOST_LOGINS)
    private readonly codeHosts: readonly MachineLogin<unknown>[],
    private readonly unended: UnendedSignIns,
    private readonly homes: HomeStores,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!environment.windowless) {
      for (const { login } of this.shared()) {
        await login.dropLeftovers();
      }
      return;
    }
    for (const { login } of this.shared()) {
      await login
        .load()
        .catch((error: unknown) =>
          this.logger.error(
            `could not read the ${login.id} sign-in: ${String(error)}`,
          ),
        );
    }
    this.signIns.useGivenLogins((agent) =>
      this.shared().some(
        (known) => known.agent === agent && known.login.grantHeld() !== null,
      ),
    );
    this.auth.onOwnSignIn(async (agent) => {
      const known = this.shared().find((shared) => shared.agent === agent);
      const end = await known?.login.ownedHere();
      // Nothing of it is kept to try again with, so its owner is told where to end it.
      if (known !== undefined && (end === 'unconfirmed' || end === 'left')) {
        await this.unended.add([known.login.id]);
      }
    });
  }

  all(): KnownLogin[] {
    return [
      ...this.codeHosts.map((login) => ({ agent: null, login })),
      ...[...this.adapters.all()].map(([agent, adapter]): KnownLogin => {
        const login = adapter.machineLogin();
        return login instanceof MachineLogin
          ? { agent, login }
          : {
              agent,
              login: null,
              title: adapter.getConfig().identity.shortName,
              reason: login.unavailableReason,
            };
      }),
    ];
  }

  signedOutHere(agent: AgentKind): boolean {
    return this.signIns.isSignedOut(agent, null);
  }

  async here(): Promise<LoginsThere> {
    this.requireMachine();
    const agents = [...this.adapters.all().keys()].filter(isInstalled);
    const letIn = new Set(
      this.homes.known().filter((home) => !this.homes.isLeft(home)),
    );
    return {
      term: this.term,
      agents,
      logins: await Promise.all(
        this.all().map(async (known) => {
          if (known.login !== null) {
            const reading = await known.login.read();
            return {
              id: known.login.id,
              ...reading,
              from: letIn.has(reading.from ?? '') ? reading.from : null,
            };
          }
          return {
            id: known.agent,
            standing: this.signIns.isSignedIn(known.agent, null)
              ? ('own' as const)
              : ('missing' as const),
            mark: null,
            from: null,
            blocked: null,
          };
        }),
      ),
    };
  }

  async accept(
    id: string,
    { term, from, grant }: { term: string; from: string; grant?: unknown },
  ): Promise<void> {
    this.requireMachine();
    const { agent, login } = this.find(id);
    const wanted = (): boolean => term === this.term;
    await login.accept(grant, wanted, from).catch((error: unknown) => {
      throw new ConflictException(
        error instanceof OwnSignInError
          ? OWN_SIGN_IN_CODE
          : error instanceof NotAskedForError
            ? 'LOGIN_NOT_ASKED_FOR'
            : 'LOGIN_NOT_TAKEN',
        error instanceof Error ? error.message : String(error),
      );
    });
    if (agent !== null && wanted()) {
      this.changes.changed(agent, 'its owner signed it in from their Mac');
      this.signIns.signedIn(agent, null);
    }
    await this.unended.remove(id);
  }

  async equip(id: string): Promise<void> {
    this.requireMachine();
    await this.find(id).login.equip();
  }

  /** Has a session that ends by the hour last on. */
  async renew(id: string): Promise<void> {
    this.requireMachine();
    const { login } = this.find(id);
    await login.renew();
    // What is left on the disk of one taken back is not for an agent still at work.
    if (login.grantHeld() === null) {
      throw new ConflictException(
        'LOGIN_NOT_HELD',
        'No Mac has this server signed in now.',
      );
    }
  }

  async forgetAll(): Promise<LoginsForgotten> {
    this.requireMachine();
    this.term = randomUUID();
    // Every one is asked at once: what is given under the new term waits behind.
    const ended = await Promise.all(
      this.shared().map(async ({ agent, login }) => {
        const end = await login.forget();
        if (end !== 'nothing' && agent !== null) {
          this.changes.changed(agent, 'the Mac that signed it in was removed');
          this.signIns.lapsedOn(agent, null);
        }
        return { id: login.id, title: login.title, end };
      }),
    );
    const forgotten: LoginsForgotten = { unconfirmed: [], left: [] };
    for (const { id, title, end } of ended) {
      if (end === 'unconfirmed') {
        forgotten.unconfirmed.push(id);
      } else if (end === 'left') {
        forgotten.left.push(title);
      }
    }
    await this.unended.add(forgotten.unconfirmed);
    // Those replaced by a sign-in of the owner's before are told of too.
    return {
      ...forgotten,
      unconfirmed: this.unended.read().map(({ id }) => id),
    };
  }

  /** The records, each with where its vendor lets the owner end it. */
  unendedHere(): UnendedSignInsThere['signIns'] {
    this.requireMachine();
    const known = this.shared();
    return this.unended.read().flatMap(({ id, at }) => {
      const login = known.find((shared) => shared.login.id === id)?.login;
      return login === undefined ? [] : [{ id, ...login.vendor, at }];
    });
  }

  dismiss(id: string): Promise<void> {
    this.requireMachine();
    return this.unended.remove(id);
  }

  private shared(): {
    agent: AgentKind | null;
    login: MachineLogin<unknown>;
  }[] {
    return this.all().flatMap(({ agent, login }) =>
      login === null ? [] : [{ agent, login }],
    );
  }

  private find(id: string): {
    agent: AgentKind | null;
    login: MachineLogin<unknown>;
  } {
    const known = this.shared().find(({ login }) => login.id === id);
    if (known === undefined) {
      throw new NotFoundException('LOGIN_UNKNOWN', `no sign-in: ${id}`);
    }
    return known;
  }

  /** On a Mac an accepted sign-in would take the place of the user's own. */
  private requireMachine(): void {
    if (!environment.windowless) {
      throw new ConflictException(
        'NOT_A_MACHINE',
        'Sign-ins are taken only by a Geniro without a window.',
      );
    }
  }
}
