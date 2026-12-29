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
import { MachineLogin } from '../../machines/adapters/machine-login';
import type { AgentKind } from '../../runs/runs.types';
import type { LoginsForgotten, LoginsThere } from '../machine-setup.types';

export const GITHUB_LOGIN = Symbol('GITHUB_LOGIN');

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

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    private readonly signIns: AccountSignIns,
    private readonly changes: AccountChanges,
    private readonly auth: CliAuthService,
    @Inject(GITHUB_LOGIN) private readonly github: MachineLogin<unknown>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!environment.windowless) {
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
      await known?.login.ownedHere();
    });
  }

  all(): KnownLogin[] {
    return [
      { agent: null, login: this.github },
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
    return {
      agents,
      logins: await Promise.all(
        this.all().map(async (known) => {
          if (known.login !== null) {
            return { id: known.login.id, ...(await known.login.read()) };
          }
          return {
            id: known.agent,
            standing: this.signIns.isSignedIn(known.agent, null)
              ? ('own' as const)
              : ('missing' as const),
            mark: null,
            blocked: null,
          };
        }),
      ),
    };
  }

  async accept(id: string, grant: unknown): Promise<void> {
    this.requireMachine();
    const { agent, login } = this.find(id);
    await login.accept(grant).catch((error: unknown) => {
      throw new ConflictException(
        'LOGIN_NOT_TAKEN',
        error instanceof Error ? error.message : String(error),
      );
    });
    if (agent !== null) {
      this.changes.changed(agent, 'its owner signed it in from their Mac');
      this.signIns.signedIn(agent, null);
    }
  }

  /** Has a session that ends by the hour last on. */
  async renew(id: string): Promise<void> {
    this.requireMachine();
    await this.find(id).login.renew();
  }

  async forgetAll(): Promise<LoginsForgotten> {
    this.requireMachine();
    const unconfirmed: string[] = [];
    for (const { agent, login } of this.shared()) {
      const held = login.grantHeld() !== null;
      if (!(await login.forget())) {
        unconfirmed.push(login.title);
      }
      if (held && agent !== null) {
        this.changes.changed(agent, 'the Mac that signed it in was removed');
        this.signIns.lapsedOn(agent, null);
      }
    }
    return { unconfirmed };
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
