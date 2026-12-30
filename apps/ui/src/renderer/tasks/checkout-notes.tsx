import { GitBranch, type LucideIcon, TriangleAlert } from 'lucide-react';

import type { TaskStartPlace } from '../../shared/contracts';
import { HelpHint } from '../components/help-hint';
import { cn } from '../components/ui/utils';

/** Whether starting in this checkout needs the user's word first. */
export function checkoutNeedsConfirm(place: TaskStartPlace): boolean {
  return (
    place.place === 'checkout' &&
    (place.workingThreads.length > 0 || place.changedFiles !== 0)
  );
}

/** One line of the Run notice: its glyph carries the colour, its words stay ink. */
export function NoticeLine({
  icon,
  iconClassName,
  children,
}: {
  icon: LucideIcon;
  iconClassName: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <div className="flex items-start gap-[8px]">
      <span
        className={cn('flex h-[17px] shrink-0 items-center', iconClassName)}>
        <Icon className="size-[13px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

/** What a Run press should know about the checkout the agent will work in: who else is there, what is unsaved, and what a main branch means. */
export function CheckoutNotes({
  place,
}: {
  place: TaskStartPlace;
}): React.JSX.Element | null {
  if (place.place !== 'checkout') {
    return null;
  }
  const { workingThreads, changedFiles, branch } = place;
  const fullNames = workingThreads.map((thread) =>
    [thread.taskIdentifier, thread.title ?? 'Untitled chat']
      .filter((part) => part !== null)
      .join(' · '),
  );
  const namedInLine =
    workingThreads.length === 1
      ? fullNames[0]
      : workingThreads
          .map(
            (thread) =>
              thread.taskIdentifier ?? thread.title ?? 'Untitled chat',
          )
          .join(', ');
  return (
    <>
      {checkoutNeedsConfirm(place) ? (
        <div
          role="alert"
          data-slot="checkout-warning"
          className="flex flex-col gap-[6px]">
          {workingThreads.length === 0 ? null : (
            <NoticeLine icon={TriangleAlert} iconClassName="text-attention">
              <p>
                {workingThreads.length === 1
                  ? 'Another chat is working in this folder. The two can overwrite each other’s changes.'
                  : `${workingThreads.length} other chats are working in this folder. They can overwrite each other’s changes.`}
              </p>
              <p
                className="truncate text-muted-foreground"
                title={fullNames.join('\n')}>
                {namedInLine}
              </p>
            </NoticeLine>
          )}
          {changedFiles === 0 ? null : (
            <NoticeLine icon={TriangleAlert} iconClassName="text-attention">
              <p>
                {changedFiles === null
                  ? 'Git could not say whether this folder has uncommitted changes. '
                  : `${changedFiles} ${changedFiles === 1 ? 'file has' : 'files have'} uncommitted changes. `}
                The agent is told not to revert, stash or commit those changes.
              </p>
            </NoticeLine>
          )}
        </div>
      ) : null}
      {place.repository && (place.mainBranch || branch === null) ? (
        <div data-slot="checkout-main-branch">
          <NoticeLine icon={GitBranch} iconClassName="text-muted-foreground">
            <span>
              {branch === null
                ? 'No branch is checked out here'
                : `This folder is on ${branch}`}
              , so the agent will leave its changes uncommitted and open no pull
              request.
            </span>
            <span className="ml-[4px] inline-flex align-[-2px]">
              <HelpHint subject="Working on a main branch" reach="above">
                For a pull request, switch the folder to a working branch first,
                or ask the agent to create one.
              </HelpHint>
            </span>
          </NoticeLine>
        </div>
      ) : null}
    </>
  );
}
