import { act } from 'react';
import { vi } from 'vitest';

/**
 * A page that says what is near the screen: nothing is until `bring` names it.
 * Undone with the test's other stubs (`vi.unstubAllGlobals`).
 */
export function stubNearScreen(): {
  /** Brings `element` and all it holds near the screen. */
  bring: (element: Element) => Promise<void>;
  /** The margins the watches were made with. */
  margins: () => (string | undefined)[];
} {
  const watches = new Map<Element, IntersectionObserverCallback>();
  const margins: (string | undefined)[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly watched = new Set<Element>();
      constructor(
        private readonly notify: IntersectionObserverCallback,
        options?: IntersectionObserverInit & { scrollMargin?: string },
      ) {
        margins.push(options?.scrollMargin);
      }
      observe(element: Element): void {
        this.watched.add(element);
        watches.set(element, this.notify);
      }
      disconnect(): void {
        this.watched.forEach((element) => watches.delete(element));
      }
    },
  );
  return {
    bring: (element) =>
      act(async () => {
        for (const [watched, notify] of [...watches]) {
          if (element.contains(watched)) {
            notify(
              [{ isIntersecting: true } as IntersectionObserverEntry],
              {} as IntersectionObserver,
            );
          }
        }
      }),
    margins: () => margins,
  };
}
