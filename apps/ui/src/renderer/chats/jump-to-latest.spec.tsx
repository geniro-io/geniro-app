// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { JumpToLatest, type TailCatchUp } from './jump-to-latest';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(
  visible: boolean,
  catchUp: TailCatchUp | null,
  onRetry = vi.fn(),
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <JumpToLatest
        visible={visible}
        count={2}
        catchUp={catchUp}
        onJump={vi.fn()}
        onRetry={onRetry}
      />,
    );
  });
  return container;
}

const behind = (phase: TailCatchUp['phase']): TailCatchUp => ({
  runId: 'r1',
  phase,
});
const pill = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[data-slot="tail-pill"]')!;
const status = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[role="status"]')!;
const classes = (el: Element): string[] => el.className.split(/\s+/);

describe('JumpToLatest', () => {
  it('keeps a hidden pill and an empty live region with nothing to say', () => {
    const el = render(false, null);

    expect(pill(el).getAttribute('aria-hidden')).toBe('true');
    expect(classes(pill(el))).toContain('opacity-0');
    expect(status(el).textContent).toBe('');
    expect(
      el.querySelector('[data-slot="jump-to-latest-row"]')!.className,
    ).toContain('h-0');
  });

  it('says the newest are loading on its own at the tail, fading in late so a quick read never flashes it', () => {
    const el = render(false, behind('loading'));

    expect(status(el).textContent).toBe('Loading newest…');
    expect(classes(pill(el))).toContain('animate-fade-in-late');
    expect(
      el
        .querySelector('[data-slot="jump-to-latest"]')!
        .getAttribute('aria-hidden'),
    ).toBe('true');
    expect(
      pill(el).querySelector('button:not([aria-hidden="true"])'),
    ).toBeNull();
  });

  it('puts Latest and the loading words in one pill above the tail, the words fading in late', () => {
    const el = render(true, behind('loading'));

    expect(pill(el).textContent).toContain('Latest');
    expect(pill(el).textContent).toContain('· 2 new');
    expect(status(el).textContent).toBe('Loading newest…');
    expect(classes(pill(el))).not.toContain('animate-fade-in-late');
    expect(classes(status(el))).toContain('animate-fade-in-late');
  });

  it('gives a failed read a Retry that reads again', () => {
    const onRetry = vi.fn();
    const el = render(true, behind('failed'), onRetry);
    const retry = [...status(el).querySelectorAll('button')].find(
      (button) => button.textContent === 'Retry',
    )!;

    expect(status(el).textContent).toContain('Newest didn’t load');
    act(() => {
      retry.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says the thread may be behind while offline, with a Retry', () => {
    const el = render(false, behind('offline'));

    expect(status(el).textContent).toContain('Not connected · may be behind');
    expect(status(el).querySelector('button')?.textContent).toBe('Retry');
  });

  it('stays centred whatever it holds', () => {
    for (const [visible, catchUp] of [
      [true, null],
      [false, behind('failed')],
      [true, behind('loading')],
    ] as const) {
      const el = render(visible, catchUp);
      expect(classes(pill(el))).toEqual(
        expect.arrayContaining(['left-1/2', '-translate-x-1/2']),
      );
      act(() => root!.unmount());
    }
  });
});
