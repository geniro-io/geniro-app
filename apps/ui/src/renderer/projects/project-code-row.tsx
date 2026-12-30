import { GitBranch } from 'lucide-react';

import type { ProjectCode } from '../../shared/contracts';
import {
  PullRequestAccessFix,
  pullRequestAccessOnMac,
} from '../chats/pull-request-access';
import { HelpHint } from '../components/help-hint';
import { HINT_PANEL_CLASS, HoverPopover } from '../components/hover-popover';
import { MiddleCutText } from '../components/middle-cut-text';
import { Skeleton } from '../components/ui/skeleton';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { ValueRowFact } from '../components/ui/value-row';
import { isRemoteRuntime } from '../remote/remote-session';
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

function Host({ name }: { name: string }): React.JSX.Element {
  return (
    <MiddleCutText
      text={name}
      whenCut={
        <HoverPopover
          label={`Full address: ${name}`}
          panelLabel="Full address"
          className="absolute inset-0"
          triggerClassName={cn(PHONE_TOUCH_REACH_CLASS, 'size-full rounded-sm')}
          panelClassName={HINT_PANEL_CLASS}
          trigger={null}>
          <p className="text-left text-[12.5px] leading-[1.5] text-foreground [overflow-wrap:anywhere] max-sm:text-[13px]">
            {name}
          </p>
        </HoverPopover>
      }
    />
  );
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
      const forge = host === null ? undefined : FORGE_NAMES[host];
      const twoLines = access !== null || forge === undefined;
      const onMac =
        access !== null && isRemoteRuntime()
          ? pullRequestAccessOnMac(access)
          : null;
      return (
        <span className="-my-[2px] flex min-w-0 items-center gap-[10px]">
          <span
            className={cn(
              'relative flex min-w-0',
              twoLines &&
                'max-sm:flex-col max-sm:items-end max-sm:leading-[18px]',
            )}>
            <Host name={forge ?? host ?? 'Another address'} />
            <span className={cn('whitespace-pre', twoLines && 'max-sm:hidden')}>
              {' · '}
            </span>
            <span
              className={cn(
                'shrink-0 whitespace-nowrap',
                twoLines && 'max-sm:text-[13px]',
                access !== null && 'text-attention',
              )}>
              {onMac ?? signInWords(code)}
            </span>
          </span>
          {access === null ? null : (
            <PullRequestAccessFix access={access} shortWhenNarrow />
          )}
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
        <HelpHint subject="Code" reach="words">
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
