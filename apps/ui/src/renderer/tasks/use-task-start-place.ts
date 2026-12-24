import { useEffect, useState } from 'react';

import type { TaskStartPlace } from '../../shared/contracts';
import { SERVICE_SLOW } from '../../shared/service-words';
import { useLatestCallback } from '../components/use-latest-callback';
import { failureCause } from '../strip-failure';

export interface TaskStartPlaceReading {
  /** Where a Run press would start the card, as last read; null until it was. */
  place: TaskStartPlace | null;
  /** Why the latest read failed. */
  error: string | null;
  /** A read is on its way; the last reading of the same card stays until it answers. */
  checking: boolean;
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
  const [answered, setAnswered] = useState<string | null>(null);
  const asked = `${taskId}:${attempt}`;
  useEffect(() => {
    if (taskId === null) {
      setRead(null);
      setAnswered(null);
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
          setAnswered(asked);
          setRead((last) => ({
            taskId,
            place: result.ok
              ? result.place
              : last?.taskId === taskId
                ? last.place
                : null,
            error: result.ok ? null : result.error,
          }));
        }
      });
    return () => {
      live = false;
    };
  }, [taskId, asked]);
  const retry = useLatestCallback(() => {
    setAttempt((current) => current + 1);
  }, []);
  const current = read !== null && read.taskId === taskId ? read : null;
  return {
    place: current?.place ?? null,
    error: current?.error ?? null,
    checking: taskId !== null && answered !== asked,
    retry,
  };
}
