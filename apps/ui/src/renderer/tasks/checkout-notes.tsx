import { GitBranch, TriangleAlert } from 'lucide-react';

import type { TaskStartPlace } from '../../shared/contracts';
import { NoteBox } from '../components/note-box';

/** How many of the threads at work in a checkout are named before the rest are counted. */
const NAMED_THREADS = 3;

/** Whether starting in this checkout needs the user's word first. */
export function checkoutNeedsConfirm(place: TaskStartPlace): boolean {
  return (
    place.place === 'checkout' &&
    (place.workingThreads.length > 0 || place.changedFiles !== 0)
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
  const named = workingThreads.slice(0, NAMED_THREADS);
  const more = workingThreads.length - named.length;
  return (
    <>
      {checkoutNeedsConfirm(place) ? (
        <div
          role="alert"
          data-slot="checkout-warning"
          className="flex items-start gap-[10px] rounded-lg bg-attention-soft px-[12px] py-[10px] text-[13px] leading-5">
          <span className="flex h-5 shrink-0 items-center text-attention">
            <TriangleAlert className="size-[16px]" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
            {workingThreads.length === 0 ? null : (
              <div className="flex min-w-0 flex-col gap-[2px]">
                <p>
                  {workingThreads.length === 1
                    ? 'Another thread is working in this folder. The two can overwrite each other’s changes.'
                    : `${workingThreads.length} other threads are working in this folder. They can overwrite each other’s changes.`}
                </p>
                <ul className="m-0 flex min-w-0 list-none flex-col p-0 text-[12px] text-muted-foreground">
                  {named.map((thread) => (
                    <li
                      key={thread.runId}
                      className="line-clamp-2 [overflow-wrap:anywhere]">
                      {[
                        thread.taskIdentifier,
                        thread.title ?? 'Untitled thread',
                      ]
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
      {place.repository && (place.mainBranch || branch === null) ? (
        <NoteBox
          data-slot="checkout-main-branch"
          className="flex items-start gap-[10px] rounded-lg px-[12px] py-[10px] text-[12px] leading-5">
          <span className="flex h-5 shrink-0 items-center">
            <GitBranch className="size-[16px]" aria-hidden />
          </span>
          <p className="min-w-0 [overflow-wrap:anywhere]">
            {branch === null
              ? 'No branch is checked out here'
              : `This folder is on ${branch}`}
            , so the agent will leave its changes uncommitted and open no pull
            request. For a pull request, switch the folder to a working branch
            first, or ask the agent to create one.
          </p>
        </NoteBox>
      ) : null}
    </>
  );
}
