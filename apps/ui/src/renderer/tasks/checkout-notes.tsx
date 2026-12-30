import { GitBranch, TriangleAlert } from 'lucide-react';

import type { TaskStartPlace } from '../../shared/contracts';

/** How many of the threads at work in a checkout are named before the rest are counted. */
const NAMED_THREADS = 3;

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

/** What a Run press should know about the checkout the agent will work in: who else is there, what is unsaved, and what a main branch means. Plain lines, in the size of the notice that holds them. */
export function CheckoutNotes({
  place,
}: {
  place: TaskStartPlace;
}): React.JSX.Element | null {
  if (place.place !== 'checkout') {
    return null;
  }
  const { workingThreads, changedFiles, branch } = place;
  const named = workingThreads.slice(0, NAMED_THREADS);
  const more = workingThreads.length - named.length;
  return (
    <>
      {checkoutNeedsConfirm(place) ? (
        <div
          role="alert"
          data-slot="checkout-warning"
          className="flex items-start gap-[6px]">
          <span className="flex h-[17px] shrink-0 items-center text-attention">
            <TriangleAlert className="size-[13px]" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            {workingThreads.length === 0 ? null : (
              <div className="flex min-w-0 flex-col">
                <p>
                  {workingThreads.length === 1
                    ? 'Another chat is working in this folder. The two can overwrite each other’s changes.'
                    : `${workingThreads.length} other chats are working in this folder. They can overwrite each other’s changes.`}
                </p>
                <ul className="m-0 flex min-w-0 list-none flex-col p-0 text-muted-foreground">
                  {named.map((thread) => (
                    <li
                      key={thread.runId}
                      className="line-clamp-2 [overflow-wrap:anywhere]">
                      {[thread.taskIdentifier, thread.title ?? 'Untitled chat']
                        .filter((part) => part !== null)
                        .join(' · ')}
                    </li>
                  ))}
                  {more === 0 ? null : <li>{`and ${more} more`}</li>}
                </ul>
              </div>
            )}
            {changedFiles === 0 ? null : (
              <p>
                {changedFiles === null
                  ? 'Git could not say whether this folder has uncommitted changes. '
                  : `${changedFiles} ${changedFiles === 1 ? 'file has' : 'files have'} uncommitted changes. `}
                The agent is told not to revert, stash or commit those changes.
              </p>
            )}
          </div>
        </div>
      ) : null}
      {leavesNoPullRequest(place) ? (
        <div
          data-slot="checkout-main-branch"
          className="flex items-start gap-[6px] text-muted-foreground">
          <span className="flex h-[17px] shrink-0 items-center">
            <GitBranch className="size-[13px]" aria-hidden />
          </span>
          <p className="min-w-0 [overflow-wrap:anywhere]">
            {branch === null
              ? 'No branch is checked out here'
              : `This folder is on ${branch}`}
            , so the agent will leave its changes uncommitted and open no pull
            request. For a pull request, switch the folder to a working branch
            first, or ask the agent to create one.
          </p>
        </div>
      ) : null}
    </>
  );
}
