// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installLoopResizeObserver } from '../__tests__/loop-resize-observer';
import {
  type BlockFit,
  blockFitOf,
  COMPACT_BLOCK_BELOW_PX,
  TIGHT_BLOCK_BELOW_PX,
  useBlockFit,
} from './use-block-fit';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('blockFitOf', () => {
  it('is roomy from the compact width up, compact above the tight width, tight under it', () => {
    expect(blockFitOf(COMPACT_BLOCK_BELOW_PX)).toBe('roomy');
    expect(blockFitOf(COMPACT_BLOCK_BELOW_PX - 1)).toBe('compact');
    expect(blockFitOf(TIGHT_BLOCK_BELOW_PX)).toBe('compact');
    expect(blockFitOf(TIGHT_BLOCK_BELOW_PX - 1)).toBe('tight');
  });

  it('keeps every phone from 360px wide in the phone layout, never the tight one', () => {
    const gutters = 32;
    expect(blockFitOf(360 - gutters)).toBe('compact');
    expect(blockFitOf(390 - gutters)).toBe('compact');
  });
});

describe('useBlockFit', () => {
  let container: HTMLDivElement;
  let root: Root;
  let width = 0;
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const restores: (() => void)[] = [];

  function Probe({ enabled }: { enabled: boolean }): React.JSX.Element {
    const ref = useRef<HTMLDivElement>(null);
    const fit = useBlockFit(ref, enabled);
    return <div ref={ref} data-testid="probe" data-fit={fit} />;
  }

  const fitOf = (): BlockFit =>
    container
      .querySelector('[data-testid="probe"]')!
      .getAttribute('data-fit') as BlockFit;

  const flushFrames = (): void => {
    act(() => {
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) {
        callback(0);
      }
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    frames.clear();
    const clientWidth = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockImplementation(() => width);
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        nextFrame += 1;
        frames.set(nextFrame, callback);
        return nextFrame;
      });
    const caf = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((id) => {
        frames.delete(id);
      });
    restores.push(
      () => clientWidth.mockRestore(),
      () => raf.mockRestore(),
      () => caf.mockRestore(),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    for (const restore of restores.splice(0)) {
      restore();
    }
  });

  it('reads the width before the first frame, so a narrow block is never drawn wide first', () => {
    width = 400;
    act(() => root.render(<Probe enabled />));
    expect(fitOf()).toBe('compact');
    expect(frames.size).toBe(0);
  });

  it('stays roomy whatever the width while it is not enabled', () => {
    width = 200;
    act(() => root.render(<Probe enabled={false} />));
    expect(fitOf()).toBe('roomy');
  });

  it('follows the width, one level at a time, a frame after it changes', () => {
    width = 544;
    const engine = installLoopResizeObserver((element) => ({
      width: element.tagName === 'DIV' ? width : 0,
      height: 0,
    }));
    restores.push(engine.restore);
    act(() => root.render(<Probe enabled />));
    expect(fitOf()).toBe('roomy');

    width = 300;
    act(() => engine.run());
    flushFrames();
    expect(fitOf()).toBe('tight');

    width = 400;
    act(() => engine.run());
    flushFrames();
    expect(fitOf()).toBe('compact');

    width = 544;
    act(() => engine.run());
    flushFrames();
    expect(fitOf()).toBe('roomy');
  });

  it('never changes the layout inside the observer callback, which the browser reports as a loop error', () => {
    width = 544;
    const engine = installLoopResizeObserver((element) => ({
      width: element.tagName === 'DIV' ? width : 0,
      height: 0,
    }));
    restores.push(engine.restore);
    act(() => root.render(<Probe enabled />));

    width = 400;
    act(() => engine.run());

    expect(fitOf(), 'only a frame later').toBe('roomy');
    expect(engine.loopErrors).toEqual([]);
    flushFrames();
    expect(fitOf()).toBe('compact');
  });

  it('keeps its fit while the block is not laid out, so a hidden screen comes back as it was', () => {
    width = 400;
    const engine = installLoopResizeObserver((element) => ({
      width: element.tagName === 'DIV' ? width : 0,
      height: 0,
    }));
    restores.push(engine.restore);
    act(() => root.render(<Probe enabled />));
    act(() => engine.run());
    flushFrames();
    expect(fitOf()).toBe('compact');

    width = 0;
    act(() => engine.run());
    flushFrames();
    expect(fitOf(), 'a hidden screen').toBe('compact');

    width = 400;
    act(() => engine.run());
    flushFrames();
    expect(fitOf()).toBe('compact');
  });

  it('stops watching when it unmounts', () => {
    width = 544;
    const engine = installLoopResizeObserver(() => ({ width, height: 0 }));
    restores.push(engine.restore);
    act(() => root.render(<Probe enabled />));
    expect(engine.observed()).toHaveLength(1);
    act(() => root.unmount());
    expect(engine.observed()).toHaveLength(0);
    root = createRoot(container);
  });
});
