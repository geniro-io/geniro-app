// @vitest-environment jsdom
import { act, useRef } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
const band = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[data-slot="tail-band"]')!;
const status = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[role="status"]')!;
const classes = (el: Element): string[] => el.className.split(/\s+/);

describe('JumpToLatest', () => {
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

    expect(status(el).textContent).toContain('Not connected');
    expect(status(el).querySelector('button')?.textContent).toBe('Retry');
  });

  describe('over a transcript a tall docked card leaves a strip of', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    function renderOver(catchUp: TailCatchUp | null, bandHeight = 0) {
      let resized: () => void = () => undefined;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(onResize: () => void) {
            resized = onResize;
          }
          observe(): void {}
          disconnect(): void {}
        },
      );
      function Transcript(): React.JSX.Element {
        const endRef = useRef<HTMLDivElement | null>(null);
        return (
          <>
            <div data-testid="scroller">
              <div ref={endRef} />
            </div>
            <JumpToLatest
              visible
              endRef={endRef}
              catchUp={catchUp}
              onJump={vi.fn()}
              onRetry={vi.fn()}
            />
          </>
        );
      }
      ({ root, container } = openRoot());
      act(() => root!.render(<Transcript />));
      const el = container;
      Object.defineProperty(pill(el), 'offsetHeight', { value: 40 });
      Object.defineProperty(band(el), 'offsetHeight', { value: bandHeight });
      const setRoom = (clientHeight: number): void => {
        Object.defineProperty(
          el.querySelector('[data-testid="scroller"]')!,
          'clientHeight',
          { value: clientHeight, configurable: true },
        );
        act(() => resized());
      };
      return { el, setRoom };
    }
    const offered = (el: HTMLElement): boolean =>
      el
        .querySelector('[data-slot="jump-to-latest"]')!
        .getAttribute('aria-hidden') === 'false';

    it('takes Latest away until there is room for it under the header', () => {
      const { el, setRoom } = renderOver(null);

      setRoom(63);
      expect(offered(el)).toBe(false);
      expect(pill(el).getAttribute('aria-hidden')).toBe('true');

      setRoom(64);
      expect(offered(el)).toBe(true);
    });

    it('takes Latest away on a phone where its band would hide the larger half of the strip', () => {
      const { el, setRoom } = renderOver(null, 50);

      setRoom(99);
      expect(offered(el)).toBe(false);
      expect(band(el).dataset.shown).toBeUndefined();

      setRoom(100);
      expect(offered(el)).toBe(true);
      expect(band(el).dataset.shown).toBe('');
    });

    it('keeps a failed read and its Retry, on the edge of the strip', () => {
      const { el, setRoom } = renderOver(behind('failed'));

      setRoom(40);

      expect(offered(el)).toBe(false);
      expect(status(el).querySelector('button')?.textContent).toBe('Retry');
      expect(classes(pill(el))).toContain('bottom-0');
    });
  });
});
