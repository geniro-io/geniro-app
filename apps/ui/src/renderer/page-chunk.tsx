import { type ComponentType, lazy, useState } from 'react';

import { readAhead } from './stale-bundle';

export type PageChunk<Props extends object> = ComponentType<Props> & {
  /** Reads the page's code, so that its first visit draws it at once. */
  preload: () => Promise<unknown>;
};

/**
 * A page whose code is a file of its own. Unlike a bare `lazy`, which always
 * suspends on its first draw, one already read is drawn in the same commit.
 */
export function pageChunk<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): PageChunk<Props> {
  let read: ComponentType<Props> | null = null;
  let reading: Promise<ComponentType<Props>> | null = null;
  const preload = (): Promise<ComponentType<Props>> => {
    reading ??= load().then(
      (page) => {
        read = page;
        return page;
      },
      (err: unknown) => {
        reading = null;
        throw err;
      },
    );
    return reading;
  };
  const Late = lazy(async () => ({ default: await preload() }));
  function Page(props: Props): React.JSX.Element {
    const [Shown] = useState<ComponentType<Props>>(() => read ?? Late);
    return <Shown {...props} />;
  }
  return Object.assign(Page, { preload });
}

/** Reads the pages' code one after another while the window has nothing else to do. */
export function preloadPages(
  pages: readonly Pick<PageChunk<never>, 'preload'>[],
): () => void {
  let cancel = (): void => undefined;
  let stopped = false;
  const readFrom = (index: number): void => {
    const page = pages[index];
    if (page === undefined || stopped) {
      return;
    }
    cancel = onceIdle(() => {
      void readAhead(page.preload).then(() => readFrom(index + 1));
    });
  };
  readFrom(0);
  return () => {
    stopped = true;
    cancel();
  };
}

function onceIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const asked = requestIdleCallback(run, { timeout: 1000 });
    return () => cancelIdleCallback(asked);
  }
  const timer = setTimeout(run, 50);
  return () => clearTimeout(timer);
}
