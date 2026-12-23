import { useEffect, useState } from 'react';

import type { TaskStartPlace } from '../../shared/contracts';
import { SERVICE_SLOW } from '../../shared/service-words';
import { useLatestCallback } from '../components/use-latest-callback';
import { failureCause } from '../strip-failure';

export interface TaskStartPlaceReading {
  /** Where a Run press would start the card, or null until it was read. */
  place: TaskStartPlace | null;
  error: string | null;
  retry: () => void;
}

/** Where a Run press on the card would start it, read each time `taskId` is set. */
export function useTaskStartPlace(
  taskId: string | null,
): TaskStartPlaceReading {
  const [read, setRead] = useState<{
    taskId: string;
    place: TaskStartPlace | null;
    error: string | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setRead(null);
    if (taskId === null) {
      return undefined;
    }
    let live = true;
    void window.geniro
      .getTaskStartPlace(taskId)
      .catch((err: unknown) => {
        const cause = failureCause(err);
        return {
          ok: false as const,
          error: cause.kind === 'timeout' ? SERVICE_SLOW : cause.said,
        };
      })
      .then((result) => {
        if (live) {
          setRead({
            taskId,
            place: result.ok ? result.place : null,
            error: result.ok ? null : result.error,
          });
        }
      });
    return () => {
      live = false;
    };
  }, [taskId, attempt]);
  const retry = useLatestCallback(() => {
    setAttempt((current) => current + 1);
  }, []);
  const current = read !== null && read.taskId === taskId ? read : null;
  return {
    place: current?.place ?? null,
    error: current?.error ?? null,
    retry,
  };
}
