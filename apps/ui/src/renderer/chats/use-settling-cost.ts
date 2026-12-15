import { useEffect, useMemo, useState } from 'react';

import type { LiveCost } from './call-context';
import { IDLE_LIVE_STATE, type LiveState } from './live-text';

/** How long a figure stands after it went with no recorded money in its place. */
export const SETTLING_COST_MAX_MS = 5_000;

/** Less than a cent left over: a row bills the turn, not its last live reading. */
const SETTLED_USD = 0.005;

type Costs = ReadonlyMap<string, LiveCost>;

interface Shown extends LiveCost {
  recordedUsd: number;
}

interface Settling {
  runId: string | null;
  shown: ReadonlyMap<string, Shown>;
}

function nextSettling(
  held: Settling,
  runId: string | null,
  live: Costs,
  recordedOf: (key: string) => number | null,
): Settling {
  const before = held.runId === runId ? held.shown : new Map<string, Shown>();
  const shown = new Map<string, Shown>();
  let moved = held.runId !== runId;
  for (const key of new Set([...before.keys(), ...live.keys()])) {
    const last = before.get(key);
    const recordedUsd = recordedOf(key) ?? 0;
    const running = live.get(key) ?? { costUsd: 0, estimatedCostUsd: null };
    const owed =
      (last?.costUsd ?? 0) -
      Math.max(0, recordedUsd - (last?.recordedUsd ?? recordedUsd));
    const next: Shown =
      owed > running.costUsd + SETTLED_USD
        ? {
            costUsd: owed,
            estimatedCostUsd:
              last === undefined || last.estimatedCostUsd === null
                ? null
                : Math.min(last.estimatedCostUsd, owed),
            recordedUsd,
          }
        : { ...running, recordedUsd };
    if (next.costUsd > 0) {
      shown.set(key, next);
    }
    moved ||=
      (last?.costUsd ?? 0) !== next.costUsd ||
      (last?.estimatedCostUsd ?? null) !== next.estimatedCostUsd ||
      (last !== undefined && last.recordedUsd !== recordedUsd);
  }
  return moved ? { runId, shown } : held;
}

/**
 * Running costs whose money never leaves the screen before the recorded total
 * has it: each goes down only by what that total grew. The daemon takes a
 * turn's figure down as it writes the turn's row, and the total is read again
 * after that, so a plain sum fell by the whole turn in between.
 */
function useSettlingCosts(
  live: Costs,
  recordedOf: (key: string) => number | null,
  runId: string | null,
  /** The socket is down: nothing can be read in the figure's place yet. */
  paused: boolean,
): Costs {
  const [held, setHeld] = useState<Settling>(() => ({
    runId,
    shown: new Map(),
  }));
  const settling = nextSettling(held, runId, live, recordedOf);
  if (settling !== held) {
    setHeld(settling);
  }
  const { shown } = settling;
  const ahead = [...shown]
    .filter(([key, cost]) => cost.costUsd > (live.get(key)?.costUsd ?? 0))
    .map(([key]) => key)
    .join('|');
  useEffect(() => {
    if (ahead === '' || paused) {
      return;
    }
    const keys = new Set(ahead.split('|'));
    const timer = setTimeout(() => {
      setHeld((known) => ({
        ...known,
        shown: new Map([...known.shown].filter(([key]) => !keys.has(key))),
      }));
    }, SETTLING_COST_MAX_MS);
    return () => clearTimeout(timer);
  }, [ahead, paused]);
  return shown;
}

const THREAD = 'thread';

/** The whole thread's running cost, for the header's sum with `recordedUsd`. */
export function useSettlingCost(
  live: LiveCost | null,
  recordedUsd: number | null,
  runId: string | null,
  paused: boolean,
): LiveCost | null {
  const costs = useSettlingCosts(
    new Map(live === null ? [] : [[THREAD, live]]),
    () => recordedUsd,
    runId,
    paused,
  );
  return costs.get(THREAD) ?? null;
}

/** The live plane with each owner's running cost settled against its own total. */
export function useSettlingLiveText(
  liveText: ReadonlyMap<string, LiveState>,
  recordedOf: (ownerKey: string) => number | null,
  runId: string | null,
  paused: boolean,
): ReadonlyMap<string, LiveState> {
  const costs = useSettlingCosts(
    new Map(
      [...liveText].flatMap(([key, state]) =>
        (state.spentCostUsd ?? 0) > 0
          ? [
              [
                key,
                {
                  costUsd: state.spentCostUsd!,
                  estimatedCostUsd: state.spentEstimatedCostUsd ?? null,
                },
              ] as const,
            ]
          : [],
      ),
    ),
    recordedOf,
    runId,
    paused,
  );
  return useMemo(() => {
    const ahead = [...costs].filter(
      ([key, cost]) => cost.costUsd !== liveText.get(key)?.spentCostUsd,
    );
    if (ahead.length === 0) {
      return liveText;
    }
    const merged = new Map(liveText);
    for (const [key, cost] of ahead) {
      merged.set(key, {
        ...(merged.get(key) ?? IDLE_LIVE_STATE),
        spentCostUsd: cost.costUsd,
        spentEstimatedCostUsd: cost.estimatedCostUsd,
      });
    }
    return merged;
  }, [costs, liveText]);
}
