import type { Team, TeamMember } from '../teams.types';

/** The member that handles the first message, or null for a team without a usable trigger. */
export function triggerMemberId(
  team: Pick<Team, 'members' | 'triggers'>,
): string | null {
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

/**
 * {@link calleesOf} for a run whose team lost members while it ran: every
 * member may still call, but a member in `departed` is nobody's callee.
 */
export function calleeMapOf(
  members: readonly TeamMember[],
  departed: ReadonlySet<string>,
): Map<string, readonly TeamMember[]> {
  if (departed.size === 0) {
    return calleesOf(members);
  }
  const active = members.filter((member) => !departed.has(member.id));
  return new Map(
    members.map((member) => [
      member.id,
      active.filter((other) => other.id !== member.id),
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
