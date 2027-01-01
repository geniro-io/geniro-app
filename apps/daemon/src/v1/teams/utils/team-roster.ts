import type { Team, TeamMember } from '../teams.types';

/** The member that handles the first message, or null for a team without a usable trigger. */
export function triggerMemberId(team: {
  members: readonly Pick<TeamMember, 'id'>[];
  triggers: readonly Pick<Team['triggers'][number], 'member'>[];
}): string | null {
  const id = team.triggers[0]?.member;
  return id !== undefined && team.members.some((member) => member.id === id)
    ? id
    : null;
}

export function triggerMemberOf(
  team: Pick<Team, 'members' | 'triggers'>,
): TeamMember | null {
  const id = triggerMemberId(team);
  return team.members.find((member) => member.id === id) ?? null;
}

/**
 * The members that run only when called: every member but the trigger's,
 * which leads every run.
 */
export function onDemandMemberIds(
  team: Pick<Team, 'members' | 'triggers'>,
): Set<string> {
  const lead = triggerMemberId(team);
  return new Set(
    team.members.map((member) => member.id).filter((id) => id !== lead),
  );
}

/** Who may call whom in one run, and what its members are told about it. */
export interface CallScope {
  /** A saved team's members call each other freely; in a chat a called agent reaches only those whose box is ticked. */
  kind: 'team' | 'chat';
  lead: string | null;
  /** Members that joined while the run ran, with whether other agents may call them. */
  joined: ReadonlyMap<string, { callable: boolean }>;
}

/**
 * Every member of a run mapped to those it may call; one with nobody to call
 * maps to none, and still runs the call runtime, since an agent can join.
 */
export function callMapOf(
  members: readonly TeamMember[],
  departed: ReadonlySet<string>,
  scope: CallScope,
): Map<string, readonly TeamMember[]> {
  const active = members.filter((member) => !departed.has(member.id));
  return new Map(
    members.map((member) => [
      member.id,
      active.filter(
        (other) =>
          other.id !== member.id &&
          (scope.kind === 'team' ||
            member.id === scope.lead ||
            scope.joined.get(other.id)?.callable !== false),
      ),
    ]),
  );
}

/**
 * Every member a member may call: all the others. A team of one has nobody
 * to call, so it maps no caller and runs no call runtime.
 */
export function calleesOf(
  members: readonly TeamMember[],
): Map<string, readonly TeamMember[]> {
  return members.length < 2
    ? new Map<string, readonly TeamMember[]>()
    : new Map(
        members.map((member) => [
          member.id,
          members.filter((other) => other.id !== member.id),
        ]),
      );
}
