import { TriangleAlert } from 'lucide-react';

import {
  PullRequestAccessFix,
  pullRequestAccessOnMac,
} from '../chats/pull-request-access';
import { useProjectCode } from '../projects/use-project-code';
import { isRemoteRuntime } from '../remote/remote-session';

const WORDS = {
  github: { name: 'GitHub', requests: 'pull requests' },
  gitlab: { name: 'GitLab', requests: 'merge requests' },
};

/** Says before a run that the folder's host has no login on this Mac, with its fix beside the words; silent on anything less certain. */
export function RunTaskSignIn({
  folder,
}: {
  /** Null while the dialog is closed. */
  folder: string | null;
}): React.JSX.Element | null {
  const code = useProjectCode(folder);
  if (
    code?.place !== 'host' ||
    code.forge === null ||
    typeof code.signIn === 'string' ||
    (code.signIn.reason !== 'signed-out' &&
      code.signIn.reason !== 'cli-missing')
  ) {
    return null;
  }
  const { name, requests } = WORDS[code.forge];
  return (
    <div
      role="status"
      data-slot="run-task-sign-in"
      className="flex items-start gap-[6px]">
      <span className="flex h-[17px] shrink-0 items-center text-attention">
        <TriangleAlert className="size-[13px]" aria-hidden />
      </span>
      <p className="min-w-0 flex-1">
        {code.signIn.reason === 'signed-out'
          ? `Not signed in to ${name}`
          : `${code.signIn.cli} is not installed`}
        : {requests} may fail.
        {isRemoteRuntime() ? ` ${pullRequestAccessOnMac(code.signIn)}.` : null}
      </p>
      <PullRequestAccessFix
        access={code.signIn}
        className="focus-outline-inset"
      />
    </div>
  );
}
