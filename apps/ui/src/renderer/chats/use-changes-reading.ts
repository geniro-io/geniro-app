import { useMemo, useState } from 'react';

import {
  type ChangesPlan,
  type ChangesPlanInput,
  changesPlanOf,
  type ChangesReading,
  changesReadingOf,
} from './use-changes-source';
import type { ChatChanges } from './use-chat-changes';

/**
 * What a thread changed and what it comes to: one plan and one reading for the
 * chip, Details and the window.
 *
 * The folders are read against the pull requests as they stood then, so the two
 * are shown together or not at all: until a newer pair is whole, or while it
 * cannot be read, the last whole one of the thread stands. The reading is null
 * until there is one.
 */
export function useChangesReading({
  runId,
  hasFolder,
  changes,
  pullRequests,
  byKey,
}: {
  runId: string | null;
  hasFolder: boolean;
  changes: Pick<ChatChanges, 'folders' | 'settled' | 'incomplete' | 'error'>;
} & Omit<ChangesPlanInput, 'folders'>): {
  plan: ChangesPlan;
  reading: ChangesReading | null;
} {
  const { folders, settled, incomplete, error } = changes;
  const newest = useMemo(
    () => changesPlanOf({ folders, pullRequests, byKey }),
    [folders, pullRequests, byKey],
  );
  const answered = newest.pending === 0 && (settled || !hasFolder);
  const whole = answered && error === null;
  const [last, setLast] = useState<{
    runId: string | null;
    plan: ChangesPlan | null;
  }>({ runId: null, plan: null });
  if (last.runId !== runId || (whole && last.plan !== newest)) {
    setLast({ runId, plan: whole ? newest : null });
  }
  const standing = whole || last.runId !== runId ? null : last.plan;
  const plan = standing ?? newest;
  const reading = useMemo(() => {
    if (standing !== null) {
      return changesReadingOf({ plan: standing, incomplete, stale: error });
    }
    return answered
      ? changesReadingOf({ plan: newest, incomplete: error ?? incomplete })
      : null;
  }, [standing, newest, answered, incomplete, error]);
  return { plan, reading };
}
