import { GitBranch } from 'lucide-react';

import type { ProjectCode } from '../../shared/contracts';
import { PullRequestAccessFix } from '../chats/pull-request-access';
import { HelpHint } from '../components/help-hint';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';
import { ValueRowFact } from '../components/ui/value-row';
import { useProjectCode } from './use-project-code';

const FORGE_NAMES: Record<string, string> = {
  'github.com': 'GitHub',
  'gitlab.com': 'GitLab',
};

type HostedCode = Extract<ProjectCode, { place: 'host' }>;

function signInWords({ signIn }: HostedCode): string {
  if (signIn === 'signed-in') {
    return 'signed in';
  }
  if (signIn === 'unread' || signIn.reason === 'no-access') {
    return 'sign-in not checked';
  }
  switch (signIn.reason) {
    case 'signed-out':
      return 'not signed in';
    case 'cli-missing':
      return `${signIn.cli} is not installed`;
    case 'outdated-cli':
      return `${signIn.cli} is out of date`;
  }
}

function CodeValue({ code }: { code: ProjectCode }): React.JSX.Element {
  switch (code.place) {
    case 'unread':
      return <span>Couldn’t read the folder</span>;
    case 'no-repository':
      return <span>Not a git repository</span>;
    case 'local':
      return <span>Git, on this Mac only</span>;
    case 'host': {
      const { host, signIn } = code;
      const access = typeof signIn === 'string' ? null : signIn;
      return (
        <span className="-my-[2px] flex min-w-0 flex-wrap items-center justify-end gap-x-[10px] gap-y-[6px]">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {host === null ? 'Another address' : (FORGE_NAMES[host] ?? host)}
            {' · '}
            <span
              className={cn(
                'whitespace-nowrap',
                access !== null && 'text-attention',
              )}>
              {signInWords(code)}
            </span>
          </span>
          {access === null ? null : <PullRequestAccessFix access={access} />}
        </span>
      );
    }
  }
}

/** Where the project's code lives and whether agents can open pull requests there: read from the folder, so there is nothing to set. */
export function ProjectCodeRow({
  folder,
}: {
  folder: string;
}): React.JSX.Element {
  const code = useProjectCode(folder);
  return (
    <ValueRowFact
      icon={<GitBranch />}
      label="Code"
      hint={
        <HelpHint subject="Code" reach="past">
          <p>
            Agents push and open pull requests with your own login on this Mac:
            gh for GitHub, glab for GitLab. Geniro only checks that it is there.
          </p>
        </HelpHint>
      }
      value={
        code === null ? (
          <Skeleton className="w-[120px]" />
        ) : (
          <CodeValue code={code} />
        )
      }
    />
  );
}
