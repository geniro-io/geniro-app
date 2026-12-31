import { Injectable, type OnModuleInit } from '@nestjs/common';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ChatMetricsService } from '../../agents/services/chat-metrics.service';
import { effectiveAccountKey } from '../../agents/utils/plan-limits-ledger';
import { resetInstantFrom } from '../../teams/utils/reset-instant';
import type {
  BackgroundAccount,
  BackgroundAllowance,
  BackgroundHold,
  BackgroundLimitWindow,
} from '../background-jobs.types';
import { limitWindowOf } from '../utils/limit-window';

/** From this much of an account's allowance on, what is left is for the user's own work. */
export const NEAR_LIMIT_PERCENT = 90;
/** How long an account counts as spent when its CLI named no reset. */
export const HOLD_RETRY_MS = 60 * 60_000;

interface SpentNote {
  /** Null: every model of the account. */
  model: string | null;
  window: BackgroundLimitWindow | null;
  until: number;
  /** Whether the CLI named `until`, or it is only when to try again. */
  named: boolean;
}

/** Two accounts are one when this is equal, whichever way their folder is spelled. */
export function accountIdOf({
  agentKind,
  configDir,
}: BackgroundAccount): string {
  return effectiveAccountKey(agentKind, configDir, null, null) ?? agentKind;
}

/**
 * What is known of the accounts background requests run on: what a refused
 * request said, what a chat's plan reading showed, and whether it is signed
 * in. Asks no CLI. The notes are in memory; a waiting job brings its own back
 * after a restart (`note`).
 */
@Injectable()
export class BackgroundAccountsService implements OnModuleInit {
  private readonly spent = new Map<string, SpentNote[]>();
  /** When a request last met a lapsed login, by account. */
  private readonly refusedAt = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    private readonly metrics: ChatMetricsService,
    private readonly signIns: AccountSignIns,
  ) {}

  onModuleInit(): void {
    this.signIns.onChanged(() => this.announce());
    this.signIns.onSignedIn((agentKind, configDir) => {
      if (this.refusedAt.delete(accountIdOf({ agentKind, configDir }))) {
        this.announce();
      }
    });
  }

  onChanged(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Why a request was refused, when it is the account's allowance or login; null for any other failure. */
  readRefusal(
    account: BackgroundAccount,
    model: string | null,
    said: string,
    now = Date.now(),
  ): BackgroundHold | null {
    const failure = this.adapters.for(account.agentKind).failureFrom(said);
    if (failure.class === 'auth_expired') {
      this.refusedAt.set(accountIdOf(account), now);
      return {
        account,
        cause: 'signed_out',
        window: null,
        usedPercent: null,
        resetsAt: null,
      };
    }
    if (failure.class !== 'rate_limited') {
      return null;
    }
    const known = this.metrics.knownPlanWindow(
      account.agentKind,
      account.configDir,
      model ?? '',
    );
    const named =
      (failure.resetsAt === null
        ? null
        : resetInstantFrom(failure.resetsAt, new Date(now))) ??
      (known !== null && known.percent >= 100
        ? Date.parse(known.resetsAt ?? '')
        : null);
    const hold: BackgroundHold = {
      account,
      cause: 'limit',
      window:
        limitWindowOf(said) ??
        (known !== null && known.percent >= 100
          ? limitWindowOf(known.label)
          : null),
      usedPercent: 100,
      resetsAt:
        named !== null && named > now ? new Date(named).toISOString() : null,
    };
    this.note(hold, model, now);
    return hold;
  }

  /** Remember a spent allowance for every request on that account. */
  note(hold: BackgroundHold, model: string | null, now = Date.now()): void {
    if (hold.cause !== 'limit') {
      return;
    }
    const until =
      hold.resetsAt === null ? now + HOLD_RETRY_MS : Date.parse(hold.resetsAt);
    if (until <= now) {
      return;
    }
    const id = accountIdOf(hold.account);
    const covers = hold.window === null ? model : null;
    this.spent.set(id, [
      ...(this.spent.get(id) ?? []).filter((note) => note.model !== covers),
      {
        model: covers,
        window: hold.window,
        until,
        named: hold.resetsAt !== null,
      },
    ]);
    this.announce();
  }

  /** A request on this account was answered, so nothing noted of it stands. */
  worked(account: BackgroundAccount): void {
    if (this.spent.delete(accountIdOf(account))) {
      this.announce();
    }
  }

  allowance(
    account: BackgroundAccount,
    model: string | null,
    now = Date.now(),
  ): BackgroundAllowance {
    const { agentKind, configDir } = account;
    const signedOut = this.signIns.isSignedOut(agentKind, configDir);
    const note = (this.spent.get(accountIdOf(account)) ?? [])
      .filter(
        (entry) =>
          entry.until > now && (entry.model === null || entry.model === model),
      )
      .sort((a, b) => b.until - a.until)[0];
    if (note !== undefined) {
      return {
        account,
        signedOut,
        usedPercent: 100,
        window: note.window,
        resetsAt: note.named ? new Date(note.until).toISOString() : null,
      };
    }
    const known = this.metrics.knownPlanWindow(
      agentKind,
      configDir,
      model ?? '',
    );
    return {
      account,
      signedOut,
      usedPercent: known?.percent ?? null,
      window: known === null ? null : limitWindowOf(known.label),
      resetsAt: known?.resetsAt ?? null,
    };
  }

  /** Why nothing should be asked of this account now, or null. */
  holdOf(
    account: BackgroundAccount,
    model: string | null,
  ): BackgroundHold | null {
    const { signedOut, usedPercent, window, resetsAt } = this.allowance(
      account,
      model,
    );
    if (signedOut) {
      return {
        account,
        cause: 'signed_out',
        window: null,
        usedPercent: null,
        resetsAt: null,
      };
    }
    return usedPercent === null || usedPercent < NEAR_LIMIT_PERCENT
      ? null
      : {
          account,
          cause: usedPercent >= 100 ? 'limit' : 'near_limit',
          window,
          usedPercent,
          resetsAt,
        };
  }

  isSignedOut({ agentKind, configDir }: BackgroundAccount): boolean {
    return this.signIns.isSignedOut(agentKind, configDir);
  }

  /**
   * Whether requests that waited for this account's login may run: it reads as
   * signed in, and has worked since the last one it refused. A CLI can call an
   * expired login signed in.
   */
  isBack(account: BackgroundAccount): boolean {
    const { agentKind, configDir } = account;
    const refusedAt = this.refusedAt.get(accountIdOf(account));
    return (
      this.signIns.isSignedIn(agentKind, configDir) &&
      (refusedAt === undefined ||
        this.signIns.overtaken(agentKind, configDir, refusedAt) === 'signed-in')
    );
  }

  private announce(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
