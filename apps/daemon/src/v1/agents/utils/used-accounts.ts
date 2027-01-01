import type { AgentKind } from '../../runs/runs.types';
import type { TeamMember } from '../../teams/teams.types';
import { poolMemberNode } from '../../teams/utils/agent-pool';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import type { KindRowsView } from '../chat.types';
import { asNumber, asRecord, asString, parseJsonColumn } from './json-util';
import { type TurnAccount, turnAccountOf } from './turn-account';
import { reportedModelOf, turnAgentKindOf } from './usage-figures';

/** The `system` rows that say a conversation moved to another pool member. */
export const POOL_MOVES: KindRowsView = {
  name: 'pool-moves',
  kinds: ['system'],
  keep: (row) => row.payload.includes('"member":'),
};

export interface AccountRow {
  seq: number;
  kind: string;
  memberId: string | null;
  payload: string;
}

/** A member's live process: evidence of a turn no row has ended yet. */
export interface LiveAccountUse {
  memberId: string;
  /** Its model is null for a process between turns: the rows name its last one. */
  account: TurnAccount;
}

/** One member's turns on one profile of one CLI. */
export interface AccountUse {
  agentKind: AgentKind;
  configDir: string | null;
  /**
   * False for a turn from before rows named their account: `configDir` is then
   * the member's as the run's team copy has it now, with no folder pin applied.
   */
  recorded: boolean;
  member: { id: string; name: string; lead: boolean };
  /** What the member's turns there run on now, else what its newest one ran on. */
  models: Set<string>;
}

/**
 * Which accounts a team run's members have taken a turn on, each member and
 * account once: the lead's newest first, then by first use.
 *
 * `rows` hold the turns' endings, the `call_started` rows and
 * {@link POOL_MOVES}, in seq order.
 */
export function usedAccountsOf(
  snapshot: string | null,
  rows: readonly AccountRow[],
  live: readonly LiveAccountUse[],
): AccountUse[] {
  const team = readTeamSnapshot(snapshot);
  const leadId = team === null ? null : triggerMemberId(team);
  const byId = new Map((team?.members ?? []).map((one) => [one.id, one]));
  const uses = new Map<string, AccountUse>();
  let leadKey: string | null = null;
  const note = (
    memberId: string,
    { agentKind, configDir, model }: TurnAccount,
    recorded: boolean,
  ): AccountUse => {
    const key = [memberId, agentKind, configDir ?? '', recorded].join('\u0000');
    const use = uses.get(key) ?? {
      agentKind,
      configDir,
      recorded,
      member: {
        id: memberId,
        name: byId.get(memberId)?.name ?? memberId,
        lead: memberId === leadId,
      },
      models: new Set<string>(),
    };
    uses.set(key, use);
    if (model !== null) {
      use.models = new Set([model]);
    }
    if (memberId === leadId) {
      leadKey = key;
    }
    return use;
  };
  const seats = new UnrecordedSeats();
  for (const row of rows) {
    const payload = asRecord(parseJsonColumn(row.payload));
    if (payload === null) {
      continue;
    }
    const memberId = row.memberId ?? leadId;
    const account = turnAccountOf(payload);
    if (account !== undefined) {
      if (account !== null && memberId !== null) {
        note(
          memberId,
          { ...account, model: ranModelOf(payload) ?? account.model },
          true,
        );
      }
      seats.follow(row, payload, memberId);
      continue;
    }
    const held = seats.follow(row, payload, memberId);
    const member = memberId === null ? undefined : byId.get(memberId);
    if (held === null || member === undefined) {
      continue;
    }
    const unrecorded = accountOfSeat(member, held, turnAgentKindOf(payload));
    if (unrecorded !== null) {
      note(
        member.id,
        { ...unrecorded, model: ranModelOf(payload) ?? unrecorded.model },
        false,
      );
    }
  }
  const running = new Map<AccountUse, Set<string>>();
  for (const { memberId, account } of live) {
    const use = note(memberId, account, true);
    if (account.model !== null) {
      running.set(use, (running.get(use) ?? new Set()).add(account.model));
    }
  }
  running.forEach((models, use) => {
    use.models = models;
  });
  const ordered = [...uses.entries()];
  return [
    ...ordered.filter(([key]) => key === leadKey),
    ...ordered.filter(([key]) => key !== leadKey),
  ].map(([, use]) => use);
}

function ranModelOf(payload: Record<string, unknown>): string | null {
  return (
    asString(payload.turnModel) ??
    reportedModelOf(payload) ??
    asString(payload.agentModel)
  );
}

/**
 * Which pool member ran each turn whose row names no account: one written
 * before rows did, read through the members the run's team copy has now.
 */
class UnrecordedSeats {
  private readonly ofCall = new Map<string, number>();
  private readonly ofMember = new Map<string, number>();

  /** The pool member a row proves a turn on, or null for a row that proves none. */
  follow(
    row: AccountRow,
    payload: Record<string, unknown>,
    memberId: string | null,
  ): number | null {
    const callId = asString(payload.callId);
    const seat = asNumber(payload.member);
    if (row.kind === 'call_started') {
      if (callId !== null && seat !== null) {
        this.ofCall.set(callId, seat);
      }
      return null;
    }
    if (memberId === null) {
      return null;
    }
    if (row.kind === 'system') {
      if (seat === null) {
        return null;
      }
      const left =
        callId === null
          ? asNumber(payload.fromMember)
          : (this.ofCall.get(callId) ?? null);
      // An own conversation that moved before its first turn left no session.
      const ran =
        callId !== null || asString(payload.previousSessionId) !== null;
      if (callId === null) {
        this.ofMember.set(memberId, seat);
      } else {
        this.ofCall.set(callId, seat);
      }
      return ran && left !== seat ? left : null;
    }
    // A memberless ending is the whole run's, unless a turn's figures are on
    // it: a turn of the chat this team grew out of.
    if (row.memberId === null && asRecord(payload.usage) === null) {
      return null;
    }
    return (
      asNumber(payload.turnPoolMember) ??
      asNumber(payload.nodePoolMember) ??
      (callId === null
        ? this.ofMember.get(memberId)
        : this.ofCall.get(callId)) ??
      1
    );
  }
}

/** A member's profile at that place, or its one of the CLI the turn named once the place holds another. */
function accountOfSeat(
  member: TeamMember,
  seat: number,
  agentKind: AgentKind | null,
): TurnAccount | null {
  const held = poolMemberNode(member, seat);
  const node =
    agentKind === null || held?.agent === agentKind
      ? held
      : [member, ...(member.pool ?? [])].find((one) => one.agent === agentKind);
  return node
    ? {
        agentKind: node.agent,
        configDir: node.configDir ?? null,
        model: node.model ?? null,
      }
    : null;
}
