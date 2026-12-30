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

function fixWords({ cli, reason }: PullRequestAccess): string | null {
  if (reason === 'no-access') {
    return null;
  }
  const verb = ACTION_VERB[reason];
  return reason === 'signed-out' ? verb : `${verb} ${cli}`;
}

/** What to do on the Mac, for a paired device, where the button of {@link PullRequestAccessFix} is absent. */
export function pullRequestAccessOnMac(
  access: PullRequestAccess,
): string | null {
  const words = fixWords(access);
  return words === null ? null : `${words} on your Mac`;
}

/**
 * Hands the command that fixes a missing CLI or login to the user's own
 * terminal, so it is absent on a paired device, where that terminal is another
 * computer.
 */
export function PullRequestAccessFix({
  access,
  className,
  shortWhenNarrow = false,
}: {
  access: PullRequestAccess;
  className?: string;
  /** Below `sm` only the verb is drawn, for a line whose words already name the tool; the button's name stays whole. */
  shortWhenNarrow?: boolean;
}): React.JSX.Element | null {
  const words = fixWords(access);
  const [executable, ...args] = access.command ?? [];
  const label = `${words} in Terminal`;
  return words === null ||
    executable === undefined ||
    isRemoteRuntime() ? null : (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      aria-label={shortWhenNarrow ? label : undefined}
      onClick={() => {
        void window.geniro.openInTerminal({
          command: executable,
          args,
          cwd: '/',
        });
      }}>
      <TerminalIcon
        aria-hidden="true"
        className={shortWhenNarrow ? 'max-sm:hidden' : undefined}
      />
      {shortWhenNarrow && access.reason !== 'no-access' ? (
        <span>
          {ACTION_VERB[access.reason]}
          <span className="max-sm:hidden">
            {label.slice(ACTION_VERB[access.reason].length)}
          </span>
        </span>
      ) : (
        label
      )}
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
