export interface BoxSize {
  width: number;
  height: number;
}

const LOOP_MESSAGE =
  'ResizeObserver loop completed with undelivered notifications.';

const depthOf = (element: Element): number => {
  let depth = 0;
  for (let node = element.parentNode; node; node = node.parentNode) {
    depth += 1;
  }
  return depth;
};

/**
 * A `ResizeObserver` that delivers the way a browser does, loop rule included:
 * after the callbacks ran, a box that changed at or above the shallowest depth
 * just delivered cannot be delivered again in this frame, and the window gets
 * the "undelivered notifications" error event. jsdom lays nothing out, so
 * `sizeOf` says how big a box is now; `run()` is one frame's delivery.
 *
 * Per test, restored by `restore()`.
 */
export function installLoopResizeObserver(
  sizeOf: (element: Element) => BoxSize,
): {
  run: () => void;
  observed: () => Element[];
  loopErrors: string[];
  restore: () => void;
} {
  type Callback = (
    entries: { target: Element; contentRect: BoxSize }[],
  ) => void;
  const previous = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  const observers = new Set<LoopObserver>();
  const loopErrors: string[] = [];

  class LoopObserver {
    readonly reported = new Map<Element, BoxSize>();
    constructor(readonly callback: Callback) {
      observers.add(this);
    }
    observe(target: Element): void {
      this.reported.set(target, { width: 0, height: 0 });
    }
    unobserve(target: Element): void {
      this.reported.delete(target);
    }
    disconnect(): void {
      this.reported.clear();
      observers.delete(this);
    }
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = LoopObserver;

  const onError = (event: Event): void => {
    loopErrors.push((event as ErrorEvent).message);
    event.preventDefault();
  };
  window.addEventListener('error', onError);

  const run = (): void => {
    let depth = 0;
    let skipped: number;
    for (;;) {
      const active: [LoopObserver, Element[]][] = [];
      skipped = 0;
      for (const observer of observers) {
        const targets: Element[] = [];
        for (const [target, reported] of observer.reported) {
          const now = sizeOf(target);
          if (now.width === reported.width && now.height === reported.height) {
            continue;
          }
          if (depthOf(target) > depth) {
            targets.push(target);
          } else {
            skipped += 1;
          }
        }
        if (targets.length > 0) {
          active.push([observer, targets]);
        }
      }
      if (active.length === 0) {
        break;
      }
      let shallowest = Number.POSITIVE_INFINITY;
      const deliveries = active.map(([observer, targets]) => ({
        observer,
        entries: targets.map((target) => {
          const contentRect = sizeOf(target);
          observer.reported.set(target, contentRect);
          shallowest = Math.min(shallowest, depthOf(target));
          return { target, contentRect };
        }),
      }));
      for (const { observer, entries } of deliveries) {
        observer.callback(entries);
      }
      depth = shallowest;
    }
    if (skipped > 0) {
      window.dispatchEvent(new ErrorEvent('error', { message: LOOP_MESSAGE }));
    }
  };

  return {
    run,
    observed: () =>
      [...observers].flatMap((observer) => [...observer.reported.keys()]),
    loopErrors,
    restore: () => {
      window.removeEventListener('error', onError);
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = previous;
    },
  };
}
