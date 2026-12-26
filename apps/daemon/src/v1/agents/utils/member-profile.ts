import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import { type HandOffRow, pooledOwnProfile } from './node-pool-members';
import { snapshotNodePoolProfiles } from './snapshot-config-dirs';

/** A team member with the CLI and model its last turn ran on. */
export interface MemberStamp {
  memberId: string;
  agentKind: AgentKind;
  model: string | null;
}

/**
 * The model and profile a team member's own conversation runs under now. A
 * pooled member that fell through to another pool member runs under that
 * member's CLI, model and account, and member 1's profile is another CLI's
 * directory. Null when its pool no longer says which account it is on.
 */
export async function memberProfileOf(
  run: Pick<Run, 'teamSnapshot' | 'configDir'>,
  member: MemberStamp,
  handOffRows: () => Promise<readonly HandOffRow[]>,
): Promise<{ model: string | null; configDir: string | null } | null> {
  if (snapshotNodePoolProfiles(run.teamSnapshot).has(member.memberId)) {
    const own = await pooledOwnProfile(
      run.teamSnapshot,
      member.memberId,
      member,
      handOffRows,
    );
    return own === null
      ? null
      : { model: member.model, configDir: own.configDir };
  }
  const node = readTeamSnapshot(run.teamSnapshot)?.members.find(
    (entry) => entry.id === member.memberId,
  );
  return {
    model: member.model ?? node?.model ?? null,
    configDir: node === undefined ? run.configDir : (node.configDir ?? null),
  };
}
