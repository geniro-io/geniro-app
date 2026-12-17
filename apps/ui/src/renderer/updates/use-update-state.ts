import { useEffect, useRef, useState } from 'react';

import type { UpdateState } from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';

/**
 * The renderer half of the update module.
 *
 * Main owns the state — it is the only process that can read the release feed
 * or write the bundle — and pushes it here on every change. This hook does not
 * poll and holds no rules of its own: a screen showing "downloading 62%" is
 * showing main's own reading, so the banner and Settings cannot report two
 * different things about one download.
 */
export interface UpdateController {
  /** Null until main's first answer arrives — screens render nothing for it. */
  state: UpdateState | null;
  /** Ask the release feed now (the Settings button). */
  check: () => Promise<void>;
  /** Download, verify and swap in the available update. Does NOT restart. */
  install: () => Promise<void>;
  /** Restart into an update that has finished installing (`ready`). */
  relaunch: () => Promise<void>;
  /** Run again what failed last: a check re-checks, anything later re-installs. */
  retry: () => Promise<void>;
}

export function useUpdateState(): UpdateController {
  const [state, setState] = useState<UpdateState | null>(null);
  /**
   * Whether a PUSHED state has already landed.
   *
   * The initial fetch and the subscription race: a check that finishes while
   * the initial `getUpdateState` is still in flight would otherwise be
   * overwritten by the older snapshot it resolves with, leaving the screen on
   * `idle` until something else changed.
   */
  const pushed = useRef(false);

  useEffect(() => {
    const unsubscribe = window.geniro.onUpdateState((next) => {
      pushed.current = true;
      setState(next);
    });
    void window.geniro.getUpdateState().then((initial) => {
      if (!pushed.current) {
        setState(initial);
      }
    });
    return unsubscribe;
  }, []);

  /**
   * Run one of main's update calls and adopt the state it resolves with.
   *
   * The service answers a failed check or a failed install with an `error`
   * STATE rather than a rejection, so the catch here is for the channel itself
   * — a window torn down mid-call, a handler that threw before the service was
   * reached. Without it that surfaces as an unhandled rejection and a button
   * that visibly does nothing.
   */
  const run = useLatestCallback(
    async (call: () => Promise<UpdateState>): Promise<UpdateState | null> => {
      try {
        const next = await call();
        setState(next);
        return next;
      } catch (err) {
        setState((prev) => ({
          channel: 'stable',
          heldBeta: null,
          version: null,
          currentVersion: '',
          canInstall: false,
          lastFailure: null,
          environment: { os: '', arch: '', installPath: null, logPath: '' },
          ...prev,
          phase: 'error',
          // The CHANNEL failed, not a phase of the update — a window torn down
          // mid-call, a handler that threw before the service was reached — so
          // there is no phase to name and the generic sentence is the honest
          // one. `...prev` is above this, so a real `failedPhase` main had
          // already pushed is deliberately overwritten rather than kept: it
          // described an earlier failure, not this one.
          failedPhase: null,
          progress: null,
          message: err instanceof Error ? err.message : String(err),
        }));
        return null;
      }
    },
    [],
  );

  const check = useLatestCallback(async () => {
    await run(() => window.geniro.checkForUpdates());
  }, [run]);

  const install = useLatestCallback(async () => {
    await run(() => window.geniro.installUpdate());
  }, [run]);

  const relaunch = useLatestCallback(async () => {
    await run(() => window.geniro.relaunchForUpdate());
  }, [run]);

  const retry = useLatestCallback(async () => {
    const offered =
      state !== null &&
      state.lastFailure?.step !== 'check' &&
      (state.phase === 'error' || state.phase === 'available');
    if (offered) {
      await install();
      return;
    }
    // A scheduled check's failure leaves the phase alone, and its Retry asks
    // the feed again, no more: only a failed attempt of the user's own goes on.
    const next = await run(() => window.geniro.checkForUpdates());
    if (
      state?.phase === 'error' &&
      next?.phase === 'available' &&
      next.canInstall
    ) {
      await install();
    }
  }, [state, run, install]);

  return { state, check, install, relaunch, retry };
}
