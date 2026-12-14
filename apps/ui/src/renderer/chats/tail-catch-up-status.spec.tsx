// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type TailCatchUp, TailCatchUpStatus } from './tail-catch-up-status';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(
  catchUp: TailCatchUp | null,
  { aside = false, onRetry = vi.fn(), onShown = vi.fn() } = {},
): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TailCatchUpStatus
        catchUp={catchUp}
        aside={aside}
        onRetry={onRetry}
        onShown={onShown}
      />,
    );
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

const behind = (phase: TailCatchUp['phase']): TailCatchUp => ({
  runId: 'r1',
  phase,
});

const pill = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[data-slot="tail-catch-up"]')!;

describe('TailCatchUpStatus', () => {
  it('keeps a zero-height live region on screen with nothing to say', () => {
    const el = render(null);
    const row = el.querySelector('[role="status"]')!;

    expect(row.textContent).toBe('');
    expect(row.className).toContain('h-0');
  });

  it('fades in late, so a read that lands at once never flashes it', () => {
    const el = render(behind('loading'));

    expect(pill(el).className).toContain('animate-fade-in-late');
    expect(pill(el).querySelector('button')).toBeNull();
  });

  it('gives a failed read a Retry that reads again', () => {
    const onRetry = vi.fn();
    const el = render(behind('failed'), { onRetry });

    act(() => {
      pill(el).querySelector('button')!.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says it is painted when its own fade starts, not the spinner’s', () => {
    const onShown = vi.fn();
    const el = render(behind('loading'), { onShown });
    const start = (target: Element): void => {
      act(() => {
        target.dispatchEvent(
          new Event('webkitAnimationStart', { bubbles: true }),
        );
      });
    };

    start(pill(el).firstElementChild!);
    expect(onShown).not.toHaveBeenCalled();
    start(pill(el));
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it('steps to the left while the jump to the latest is up', () => {
    expect(pill(render(behind('loading'))).className).toContain('left-1/2');
    act(() => root!.unmount());
    const aside = pill(render(behind('loading'), { aside: true })).className;
    expect(aside).toContain('left-3');
    expect(aside).not.toContain('-translate-x-1/2');
  });
});
