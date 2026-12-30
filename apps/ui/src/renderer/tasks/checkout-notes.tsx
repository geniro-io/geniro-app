import { GitBranch, type LucideIcon, TriangleAlert } from 'lucide-react';

import type { TaskStartPlace } from '../../shared/contracts';
import { HelpHint } from '../components/help-hint';
import { HINT_PANEL_CLASS, HoverPopover } from '../components/hover-popover';
import { PHONE_TOUCH_REACH_ABOVE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useTextCut } from '../components/use-text-cut';

/** Whether starting in this checkout needs the user's word first. */
export function checkoutNeedsConfirm(place: TaskStartPlace): boolean {
  return (
    place.place === 'checkout' &&
    (place.workingThreads.length > 0 || place.changedFiles !== 0)
  );
}

/** Whether the agent will open no pull request there: a checkout on a main branch, or on none. */
export function leavesNoPullRequest(place: TaskStartPlace | null): boolean {
  return (
    place?.place === 'checkout' &&
    place.repository &&
    (place.mainBranch || place.branch === null)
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

/** The chats at work in one line, with every full name behind Details where the line holds less than that. */
function WorkingChats({
  line,
  chats,
}: {
  line: string;
  chats: readonly { runId: string; name: string }[];
}): React.JSX.Element {
  const { ref, cut } = useTextCut(line);
  return (
    <div className="flex min-w-0 items-center gap-[6px]">
      <span ref={ref} className="min-w-0 truncate text-muted-foreground">
        {line}
      </span>
      {chats.length > 1 || cut ? (
        <HoverPopover
          slot="checkout-chats"
          label={`Details: ${chats.map((chat) => chat.name).join('; ')}`}
          panelLabel="Chats working in this folder"
          align="end"
          className="shrink-0"
          triggerClassName={cn(
            PHONE_TOUCH_REACH_ABOVE_CLASS,
            'rounded-sm px-[2px] text-[12px] leading-[17px] font-medium underline-offset-2 is-hover:underline',
          )}
          panelClassName={HINT_PANEL_CLASS}
          trigger="Details">
          <ul className="flex flex-col gap-[6px] text-[12.5px] leading-[1.5] text-foreground max-sm:text-[13px]">
            {chats.map((chat) => (
              <li key={chat.runId} className="[overflow-wrap:anywhere]">
                {chat.name}
              </li>
            ))}
          </ul>
        </HoverPopover>
      ) : null}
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
  const chats = workingThreads.map((thread) => ({
    runId: thread.runId,
    name: [thread.taskIdentifier, thread.title ?? 'Untitled chat']
      .filter((part) => part !== null)
      .join(' · '),
  }));
  const namedInLine =
    workingThreads.length === 1
      ? (chats[0]?.name ?? '')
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
              <WorkingChats line={namedInLine} chats={chats} />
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
      {leavesNoPullRequest(place) ? (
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
