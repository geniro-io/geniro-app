import { useState } from 'react';

import type { CameFrom, WayBack } from './components/came-from';
import type { AppView } from './components/nav-rail';
import { useLatestCallback } from './components/use-latest-callback';

const STEPS_KEPT = 20;

/** The screen on show, as a link pressed on it leaves it. */
export interface Here extends Omit<
  WayBack,
  'fromView' | 'fromId' | 'fromProjectId'
> {
  view: AppView;
  id: string | null;
  /** The project of the card shown. */
  projectId?: string;
}

/**
 * The way back over links between screens. A jump is noted before its screen
 * opens, and each back arrow takes the last one; `reset` is for a press that
 * starts over, such as a section of the rail.
 */
export function useCameFrom(here: () => Here): {
  cameFrom: CameFrom | null;
  note: (view: AppView, id: string | null) => void;
  reset: () => void;
  /** Goes back to the screen of `view` that showed this card; false when no link was pressed there. */
  returnTo: (view: AppView, projectId: string, id: string) => boolean;
} {
  const [steps, setSteps] = useState<readonly CameFrom[]>([]);
  const note = useLatestCallback((view: AppView, id: string | null): void => {
    const from = here();
    if (from.view === view && from.id === id && id !== null) {
      return;
    }
    const step: CameFrom = {
      view,
      id,
      label: from.label,
      page: from.page,
      fromView: from.view,
      fromId: from.id,
      fromProjectId: from.projectId,
      go: () => {
        setSteps((held) => {
          const at = held.indexOf(step);
          return at === -1 ? held : held.slice(0, at);
        });
        from.go();
      },
      forget: () =>
        setSteps((held) => (held.at(-1) === step ? NO_STEPS : held)),
    };
    setSteps((held) => [...held, step].slice(-STEPS_KEPT));
  }, []);
  const reset = useLatestCallback((): void => {
    setSteps((held) => (held.length === 0 ? held : NO_STEPS));
  }, []);
  const returnTo = useLatestCallback(
    (view: AppView, projectId: string, id: string): boolean => {
      const step = steps.findLast(
        (held) =>
          held.fromView === view &&
          held.fromId === id &&
          held.fromProjectId === projectId,
      );
      step?.go();
      return step !== undefined;
    },
    [],
  );
  return { cameFrom: steps.at(-1) ?? null, note, reset, returnTo };
}

const NO_STEPS: readonly CameFrom[] = [];
