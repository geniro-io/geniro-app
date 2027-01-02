import { TerminalIcon } from 'lucide-react';

import type { PullRequestAccess } from '../../shared/contracts';
import { CopyCommand } from '../components/copy-command';
import { Button } from '../components/ui/button';
import { serverName } from '../remote/host-name';
import { isRemoteRuntime } from '../remote/remote-session';
import { formatRoute } from '../routing';
import { ChatLink } from './browser/chat-link';

const GITHUB_ACCOUNTS = formatRoute({
  view: 'settings',
  section: 'integrations',
  setting: 'github',
});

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
  const { account, cli, host, path, reason } = access;
  const what = cli === 'glab' ? 'GitLab' : 'GitHub';
  const noun = cli === 'glab' ? 'merge requests' : 'pull requests';
  switch (reason) {
    case 'cli-missing':
      return `${what} state is not shown: ${cli} is not installed.`;
    case 'signed-out':
      return cli === 'glab'
        ? `Not signed in to ${host} on this Mac.`
        : account === undefined
          ? 'Not signed in to GitHub on this Mac.'
          : `GitHub account ${account} is signed out.`;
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
 * Says in place why a pull request has no state, as muted text: never a toast
 * or a red mark, because a missing CLI is the user's setup, not a failure. The
 * button hands the fixing command to the user's own terminal, or opens the
 * accounts for a GitHub sign-in. It is absent on a paired device, where that
 * terminal is another computer. The page of a server has no terminal either and
 * shows the command to run there over SSH.
 */
export function PullRequestAccessNote({
  access,
  onServer = serverName() !== null,
}: {
  access: PullRequestAccess;
  onServer?: boolean;
}): React.JSX.Element {
  const label = buttonLabel(access);
  const command = access.command;
  const [executable, ...args] = command ?? [];
  const canRun =
    label !== null && executable !== undefined && !isRemoteRuntime();
  const signsInHere =
    access.reason === 'signed-out' && access.cli === 'gh' && !isRemoteRuntime();
  return (
    <div
      data-slot="pull-request-access"
      className="mx-2 mt-1 mb-2 flex flex-col items-start gap-[6px] rounded-lg bg-muted p-2 type-meta text-muted-foreground">
      <span>{pullRequestAccessText(access)}</span>
      {signsInHere ? (
        <Button asChild variant="outline" size="sm">
          <ChatLink href={GITHUB_ACCOUNTS}>Sign in</ChatLink>
        </Button>
      ) : canRun ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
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
      ) : onServer && command !== null ? (
        <CopyCommand command={command.join(' ')} />
      ) : null}
    </div>
  );
}
