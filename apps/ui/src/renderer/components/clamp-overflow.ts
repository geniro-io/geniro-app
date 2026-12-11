import { flushSync } from 'react-dom';

type Report = (cut: boolean) => void;

const watched = new Map<HTMLElement, Report>();
const due = new Set<HTMLElement>();
let observer: ResizeObserver | null = null;
let flushQueued = false;

/** A box its line clamp cuts may report only those lines as its scroll height, so the clamp is lifted for the reading. */
function lift(body: HTMLElement): () => void {
  const saved = {
    display: body.style.display,
    clamp: body.style.webkitLineClamp,
    overflow: body.style.overflow,
  };
  body.style.display = 'block';
  body.style.webkitLineClamp = 'unset';
  body.style.overflow = 'visible';
  return () => {
    body.style.display = saved.display;
    body.style.webkitLineClamp = saved.clamp;
    body.style.overflow = saved.overflow;
  };
}

/**
 * Whether each clamped body cuts its text. Every read of one phase happens
 * before any write of the next, so the whole batch costs two layouts however
 * many bodies it holds.
 */
export function clampedBodiesCut(bodies: readonly HTMLElement[]): boolean[] {
  const shown = bodies.map((body) => body.clientHeight);
  const restores = bodies.map(lift);
  const whole = bodies.map((body) => body.scrollHeight);
  restores.forEach((restore) => restore());
  return whole.map((height, index) => height > (shown[index] ?? 0));
}

function flush(): void {
  flushQueued = false;
  const bodies = [...due].filter((body) => watched.has(body));
  due.clear();
  if (bodies.length === 0) {
    return;
  }
  const cut = clampedBodiesCut(bodies);
  flushSync(() => {
    bodies.forEach((body, index) => watched.get(body)?.(cut[index] ?? false));
  });
}

function schedule(body: HTMLElement): void {
  due.add(body);
  if (!flushQueued) {
    flushQueued = true;
    queueMicrotask(flush);
  }
}

/**
 * Reports whether `body` cuts its text now and after every resize. Bodies
 * watched in one commit or one resize are measured together.
 */
export function watchClampedBody(
  body: HTMLElement,
  report: Report,
): () => void {
  if (typeof ResizeObserver === 'undefined') {
    report(clampedBodiesCut([body])[0] ?? false);
    return () => {};
  }
  observer ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement && watched.has(entry.target)) {
        schedule(entry.target);
      }
    }
  });
  watched.set(body, report);
  observer.observe(body);
  schedule(body);
  return () => {
    watched.delete(body);
    due.delete(body);
    observer?.unobserve(body);
  };
}
