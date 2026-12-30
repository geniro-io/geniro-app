import { TerminalIcon } from 'lucide-react';

import type { PullRequestAccess } from '../../shared/contracts';
import { Button } from '../components/ui/button';
import { isRemoteRuntime } from '../remote/remote-session';

const ACTION_VERB: Record<
  Exclude<PullRequestAccess['reason'], 'no-access'>,
  string
> = {
  'cli-missing': 'Install',
  'signed-out': 'Sign in',
  'outdated-cli': 'Update',
};

/** What is missing, in one sentence, for a pull request or merge request whose state could not be read. */
export function pullRequestAccessText(access: PullRequestAccess): string {
  const { cli, host, path, reason } = access;
  const what = cli === 'glab' ? 'GitLab' : 'GitHub';
  const noun = cli === 'glab' ? 'merge requests' : 'pull requests';
  switch (reason) {
    case 'cli-missing':
      return `${what} state is not shown: ${cli} is not installed.`;
    case 'signed-out':
      return cli === 'glab'
        ? `Not signed in to ${host} on this Mac.`
        : 'Not signed in to GitHub on this Mac.';
    case 'no-access':
      return `No access to ${path ?? 'this project'} on ${host}.`;
    case 'outdated-cli':
      return `Update ${cli} to read ${noun}.`;
  }
}

function buttonLabel(access: PullRequestAccess): string | null {
  if (access.reason === 'no-access') {
    return null;
  }
  const verb = ACTION_VERB[access.reason];
  return access.reason === 'signed-out'
    ? `${verb} in Terminal`
    : `${verb} ${access.cli} in Terminal`;
}

/**
 * Hands the command that fixes a missing CLI or login to the user's own
 * terminal, so it is absent on a paired device, where that terminal is another
 * computer.
 */
export function PullRequestAccessFix({
  access,
  className,
}: {
  access: PullRequestAccess;
  className?: string;
}): React.JSX.Element | null {
  const label = buttonLabel(access);
  const [executable, ...args] = access.command ?? [];
  return label === null ||
    executable === undefined ||
    isRemoteRuntime() ? null : (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      onClick={() => {
        void window.geniro.openInTerminal({
          command: executable,
          args,
          cwd: '/',
        });
      }}>
      <TerminalIcon aria-hidden="true" />
      {label}
    </Button>
  );
}

/**
 * Says in place why a pull request has no state, as muted text: never a toast
 * or a red mark, because a missing CLI is the user's setup, not a failure.
 */
export function PullRequestAccessNote({
  access,
}: {
  access: PullRequestAccess;
}): React.JSX.Element {
  return (
    <div
      data-slot="pull-request-access"
      className="mx-2 mt-1 mb-2 flex flex-col items-start gap-[6px] rounded-lg bg-muted p-2 type-meta text-muted-foreground">
      <span>{pullRequestAccessText(access)}</span>
      <PullRequestAccessFix access={access} />
    </div>
  );
}
