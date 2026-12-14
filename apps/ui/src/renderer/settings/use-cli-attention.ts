import { useEffect, useMemo, useRef, useState } from 'react';

import { signedOutAccounts } from '../../shared/cli-sign-ins';
import type { CliDetection } from '../../shared/contracts';
import { keepIfSame } from '../components/same-read';
import { useLatestCallback } from '../components/use-latest-callback';
import type { DaemonClient } from '../daemon-client';
import {
  DETECTION_MAX_AGE_MS,
  SIGN_INS_ONLY_MAX_AGE_MS,
} from '../teams/use-sign-in-health';
import { cliUpdateWaits } from './cli-update-waits';
import { type CliUpdatesController, useCliUpdates } from './use-cli-updates';

export interface CliAttention {
  updatesAvailable: number;
  signInsNeeded: number;
  /** Null until a reading lands in this window. */
  detections: CliDetection[] | null;
  updates: CliUpdatesController;
  adopt: (detections: CliDetection[]) => void;
  /** Read again: `fresh` probes the CLIs, otherwise main may answer from its cache. */
  refresh: (fresh: boolean) => void;
}

/** The installed CLIs that said a newer version of themselves exists. */
export function cliUpdatesAvailable(
  detections: readonly CliDetection[],
): CliDetection[] {
  return detections.filter(
    (detection) => detection.found && detection.update.available === true,
  );
}

export function countCliUpdatesWaiting(
  detections: readonly CliDetection[],
  updates: Pick<CliUpdatesController, 'updating' | 'results'>,
): number {
  return detections.filter((detection) =>
    cliUpdateWaits(
      detection,
      updates.updating.has(detection.kind),
      updates.results[detection.kind],
    ),
  ).length;
}

export function countCliSignInsNeeded(
  detections: readonly CliDetection[],
): number {
  return detections.reduce(
    (total, detection) => total + signedOutAccounts(detection),
    0,
  );
}

export function signInsNeededText(count: number): string {
  return count === 1
    ? '1 account needs sign-in'
    : `${count} accounts need sign-in`;
}

type CliReadingListener = (request: number, detections: CliDetection[]) => void;

/**
 * Every reading of the CLIs this window takes reaches every hook, newest by
 * request: a sign-in finished in one place is seen by the counts and by the
 * notice report elsewhere without waiting for their own next read.
 */
const cliReadingListeners = new Set<CliReadingListener>();
let cliReadingRequests = 0;
/** The newest reading of the window, so a hook mounted later draws it on its first render. */
let latestCliReading: {
  request: number;
  detections: CliDetection[];
} | null = null;

function publishCliReading(request: number, detections: CliDetection[]): void {
  latestCliReading = { request, detections };
  for (const listener of cliReadingListeners) {
    listener(request, detections);
  }
}

function summarizeCliReading(
  detections: CliDetection[] | null,
): Pick<CliAttention, 'signInsNeeded' | 'detections'> {
  return {
    signInsNeeded: detections === null ? 0 : countCliSignInsNeeded(detections),
    detections,
  };
}

/**
 * `signInEvents` is passed by the app shell alone, whose reading reaches every
 * other hook: a sign-in that changed anywhere is drawn without probing a CLI,
 * since main answers its last detection as the daemon now knows each account.
 */
export function useCliAttention(
  signInEvents: Pick<DaemonClient, 'onSignInsChanged'> | null = null,
): CliAttention {
  const [readings, setReadings] = useState(() =>
    summarizeCliReading(latestCliReading?.detections ?? null),
  );
  const live = useRef(true);
  const shown = useRef(latestCliReading?.request ?? 0);

  const show = useLatestCallback(
    (request: number, detections: CliDetection[]): void => {
      if (request < shown.current) {
        return;
      }
      shown.current = request;
      setReadings((held) => keepIfSame(held, summarizeCliReading(detections)));
    },
    [],
  );

  const adopt = useLatestCallback((detections: CliDetection[]): void => {
    publishCliReading(++cliReadingRequests, detections);
  }, []);

  const ask = useLatestCallback((maxAgeMs: number | undefined): void => {
    const request = ++cliReadingRequests;
    void window.geniro
      .detectClis(maxAgeMs === undefined ? undefined : { maxAgeMs })
      .then((detections) => publishCliReading(request, detections))
      .catch(() => undefined);
  }, []);
  const read = useLatestCallback(
    (fresh: boolean): void => ask(fresh ? undefined : DETECTION_MAX_AGE_MS),
    [ask],
  );
  useEffect(
    () => signInEvents?.onSignInsChanged(() => ask(SIGN_INS_ONLY_MAX_AGE_MS)),
    [signInEvents, ask],
  );

  const updates = useCliUpdates(() => read(true));
  const updatesAvailable = useMemo(
    () =>
      readings.detections === null
        ? 0
        : countCliUpdatesWaiting(readings.detections, updates),
    [readings.detections, updates],
  );

  useEffect(() => {
    live.current = true;
    const listener: CliReadingListener = (request, detections) => {
      if (live.current) {
        show(request, detections);
      }
    };
    cliReadingListeners.add(listener);
    read(false);
    const onFocus = (): void => read(false);
    window.addEventListener('focus', onFocus);
    return () => {
      live.current = false;
      cliReadingListeners.delete(listener);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return { ...readings, updatesAvailable, updates, adopt, refresh: read };
}
