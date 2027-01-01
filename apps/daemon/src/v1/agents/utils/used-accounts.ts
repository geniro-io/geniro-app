import type { AgentKind } from '../../runs/runs.types';
import type { KindRowsView } from '../chat.types';
import { asNumber, asRecord, asString, parseJsonColumn } from './json-util';
import {
  type SnapshotMember,
  snapshotMemberList,
  type SnapshotPoolProfile,
} from './snapshot-config-dirs';
import { reportedModelOf, turnAgentKindOf } from './usage-figures';

/**
 * The `payload` key of a team turn's ending naming the config directory the
 * turn ran under, null for the CLI's default: a member's profile can change for
 * the run, and its snapshot then names only the new one. Never on the wire
 * (`item-wire.ts`).
 */
export const TURN_CONFIG_DIR_KEY = 'turnConfigDir';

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
  agentKind: AgentKind;
  configDir: string | null;
}

/** One member's turns on one profile of one CLI. */
export interface AccountUse {
  agentKind: AgentKind;
  /** As the member names it, null for the CLI's default profile. */
  configDir: string | null;
  member: { id: string; name: string; lead: boolean };
  models: Set<string>;
}

/**
 * Which profiles a team run's members have taken a turn on, each member and
 * profile once: the lead's newest profile first, then by first use.
 *
 * `rows` hold the turns' endings, the `call_started` rows and
 * {@link POOL_MOVES}, in seq order.
 */
export function usedAccountsOf(
  snapshot: string | null,
  rows: readonly AccountRow[],
  live: readonly LiveAccountUse[],
): AccountUse[] {
  const { members, leadId } = snapshotMemberList(snapshot);
  const byId = new Map(members.map((member) => [member.id, member]));
  const uses = new Map<string, AccountUse>();
  let leadKey: string | null = null;
  const note = (
    memberId: string,
    profile: SnapshotPoolProfile,
    model: string | null,
  ): void => {
    const key = [memberId, profile.agentKind, profile.configDir ?? ''].join(
      '\u0000',
    );
    let use = uses.get(key);
    if (use === undefined) {
      use = {
        agentKind: profile.agentKind,
        configDir: profile.configDir,
        member: {
          id: memberId,
          name: byId.get(memberId)?.name ?? memberId,
          lead: memberId === leadId,
        },
        models: new Set(),
      };
      uses.set(key, use);
    }
    if (model !== null) {
      use.models.add(model);
    }
    if (memberId === leadId) {
      leadKey = key;
    }
  };
  // The pool member holding each call and each member's own conversation.
  const callSeats = new Map<string, number>();
  const ownSeats = new Map<string, number>();
  for (const row of rows) {
    const payload = asRecord(parseJsonColumn(row.payload));
    const callId = asString(payload?.callId);
    const seat = asNumber(payload?.member);
    if (row.kind === 'call_started') {
      if (callId !== null && seat !== null) {
        callSeats.set(callId, seat);
      }
      continue;
    }
    const memberId = row.memberId ?? leadId;
    const member = memberId === null ? undefined : byId.get(memberId);
    if (memberId === null || payload === null) {
      continue;
    }
    if (row.kind === 'system') {
      if (seat === null) {
        continue;
      }
      const left =
        callId === null
          ? asNumber(payload.fromMember)
          : (callSeats.get(callId) ?? null);
      // An own conversation that moved before its first turn left no session.
      const ran =
        callId === null ? asString(payload.previousSessionId) !== null : true;
      const profile = left === null ? null : seatOf(member, left);
      if (profile && ran && left !== seat) {
        note(memberId, profile, profile.model);
      }
      (callId === null ? ownSeats : callSeats).set(callId ?? memberId, seat);
      continue;
    }
    const heldSeat =
      asNumber(payload.turnPoolMember) ??
      asNumber(payload.nodePoolMember) ??
      (callId === null ? ownSeats.get(memberId) : callSeats.get(callId)) ??
      1;
    const profile = profileOfTurn(payload, member, heldSeat);
    if (profile !== null) {
      note(
        memberId,
        profile,
        asString(payload.turnModel) ??
          reportedModelOf(payload) ??
          asString(payload.agentModel) ??
          profile.model,
      );
    }
  }
  for (const { memberId, agentKind, configDir } of live) {
    const named = byId
      .get(memberId)
      ?.seats.find(
        (seat) => seat?.agentKind === agentKind && seat.configDir === configDir,
      );
    note(memberId, { agentKind, configDir, model: null }, named?.model ?? null);
  }
  const ordered = [...uses.entries()];
  return [
    ...ordered.filter(([key]) => key === leadKey),
    ...ordered.filter(([key]) => key !== leadKey),
  ].map(([, use]) => use);
}

function seatOf(
  member: SnapshotMember | undefined,
  seat: number,
): SnapshotPoolProfile | null {
  return member?.seats[seat - 1] ?? null;
}

/** The profile one ended turn ran on, or null when nothing tells it. */
function profileOfTurn(
  payload: Record<string, unknown>,
  member: SnapshotMember | undefined,
  heldSeat: number,
): SnapshotPoolProfile | null {
  const agentKind = turnAgentKindOf(payload);
  const held = seatOf(member, heldSeat);
  if (agentKind !== null && TURN_CONFIG_DIR_KEY in payload) {
    const configDir = asString(payload[TURN_CONFIG_DIR_KEY]);
    return {
      agentKind,
      configDir,
      model: held?.agentKind === agentKind ? held.model : null,
    };
  }
  // A row from before turns named their profile, by a member since moved to another CLI.
  return agentKind === null || held?.agentKind === agentKind
    ? held
    : (member?.seats.find((seat) => seat?.agentKind === agentKind) ?? null);
}
