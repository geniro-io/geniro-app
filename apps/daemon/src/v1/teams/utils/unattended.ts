import { isChatRun } from '../../agents/utils/run-kind';
import type { Run } from '../../runs/entity/run.entity';
import type { Team } from '../teams.types';
import { poolMemberNode, poolSize } from './agent-pool';
import { triggerMemberOf } from './team-roster';
import { readTeamSnapshot } from './team-snapshot';

/**
 * Only `auto` runs tools without a question. `autoReview` can still ask the
 * person about a risky call, so it counts as attended.
 */
export function isUnattendedApproval(
  approval: string | null | undefined,
): boolean {
  return approval === 'auto';
}

/**
 * Whether a run's own writes to an armed board count as unattended work it may
 * hand out: a run of a saved team (each member is gated by its own mode), or a
 * chat whose own agent is in `auto` in every slot of its pool, whoever it
 * called since.
 */
export function runsUnattended(
  run: Pick<Run, 'teamId' | 'teamOrigin' | 'approval' | 'teamSnapshot'>,
): boolean {
  if (run.teamId === null) {
    return isUnattendedApproval(run.approval);
  }
  if (!isChatRun(run)) {
    return true;
  }
  const team = readTeamSnapshot(run.teamSnapshot);
  const lead = team === null ? null : triggerMemberOf(team);
  return (
    team !== null &&
    lead !== null &&
    membersThatAsk({ ...team, members: [lead] }).length === 0
  );
}

/**
 * The members of a team that can stop and wait for a person to APPROVE
 * something — every member whose approval mode is not `auto`. An approval
 * request never expires and a turn waiting on one is exempt from its silence
 * deadline, so such a member, run with nobody watching, parks for good.
 *
 * `auto` alone, not "anything but ask": `acceptEdits` and `plan` route shell
 * commands (and, for `plan`, everything) to the same approval seam. A member
 * asks when ANY of its pool members does — a call may land on any of them.
 */
export function membersThatAsk(team: Team): string[] {
  return team.members.filter(mayAsk).map((member) => member.name);
}

/** The ids of the others. */
export function membersThatNeverAsk(team: Team): string[] {
  return team.members
    .filter((member) => !mayAsk(member))
    .map((member) => member.id);
}

function mayAsk(member: Team['members'][number]): boolean {
  return Array.from(
    { length: poolSize(member) },
    (_, i) => poolMemberNode(member, i + 1)!.approval,
  ).some((approval) => !isUnattendedApproval(approval));
}

/**
 * `team` with every member and every pool member in `auto`: the team a board
 * card's run works with, whatever modes its members were authored in.
 */
export function everyMemberInAuto(team: Team): Team {
  return {
    ...team,
    members: team.members.map((member) => ({
      ...member,
      approval: 'auto' as const,
      ...(member.pool === undefined
        ? {}
        : {
            pool: member.pool.map((entry) => ({
              ...entry,
              approval: 'auto' as const,
            })),
          }),
    })),
  };
}

/**
 * Every member of a team that would run tools WITHOUT asking — a member or
 * pool member whose approval mode, its own or inherited, is `auto` — named by
 * the member's unique id (its name beside it when they differ), and a pool
 * member by its number. The inverse reading of {@link membersThatAsk}, over
 * the same pool helpers, so the two can never disagree about a member.
 *
 * TWIN PARSER: `runsUnasked` in `apps/ui/src/renderer/teams/member-schema.ts`
 * reads the same rule per member for the proposal card.
 */
export function agentsThatRunAuto(team: Team): string[] {
  return team.members.flatMap((member) => {
    const label =
      member.name !== member.id ? `${member.name} (${member.id})` : member.id;
    return Array.from({ length: poolSize(member) }, (_, i) => i + 1)
      .filter((index) =>
        isUnattendedApproval(poolMemberNode(member, index)!.approval),
      )
      .map((index) =>
        index === 1 ? label : `${label} — pool member ${index}`,
      );
  });
}
