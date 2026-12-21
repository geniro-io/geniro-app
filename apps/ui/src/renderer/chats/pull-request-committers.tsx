import type { PullRequestRef } from '../../shared/contracts';
import { AvatarStack } from '../components/member-avatar';
import type { RunCommitMember } from './run-commit-members';
import { usePullRequestCommitters } from './use-pull-request-committers';

/** The team members who made commits in the pull request, once it is `active` and the host has answered. */
export function PullRequestCommitters({
  pullRequest,
  active,
}: {
  pullRequest: PullRequestRef;
  active: boolean;
}): React.JSX.Element | null {
  const members = usePullRequestCommitters(pullRequest, active);
  return members.length === 0 ? null : <CommitterStack members={members} />;
}

/** The team members who made commits in a pull request, as a stack of faces with their names on one hover. */
export function CommitterStack({
  members,
}: {
  members: readonly RunCommitMember[];
}): React.JSX.Element {
  return (
    <span data-slot="pull-request-committers" className="self-center">
      <AvatarStack
        size={20}
        max={3}
        title={`Commits by ${members.map((member) => member.memberName).join(', ')}`}
        people={members.map((member) => ({
          key: member.memberId,
          name: member.memberName,
          avatar: member.avatar,
        }))}
      />
    </span>
  );
}
