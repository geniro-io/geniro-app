// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ArtifactPreviewRoot,
  PREVIEW_SETTLE_MS,
} from './artifact-preview-root';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('ArtifactPreviewRoot', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    for (const name of Object.keys(document.documentElement.dataset)) {
      delete document.documentElement.dataset[name];
    }
  });

  const report = (height: number): void => {
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'geniro-artifact', type: 'height', height },
        }),
      );
    });
  };

  const preview = (): void => {
    act(() => {
      root.render(
        <ArtifactPreviewRoot
          src="http://127.0.0.1:47615/v1/artifacts/preview/x?key=y"
          theme="light"
        />,
      );
    });
  };
  const frameHeight = (): string =>
    container.querySelector<HTMLElement>('[data-slot="artifact-preview"]')
      ?.style.height ?? '';
  const answer = (page: (frame: number) => number, turns: number): void => {
    for (let turn = 0; turn < turns; turn += 1) {
      report(page(parseFloat(frameHeight())));
    }
  };
  const drawnHeight = (): string | undefined => {
    act(() => {
      vi.advanceTimersByTime(PREVIEW_SETTLE_MS);
    });
    return document.documentElement.dataset.previewHeight;
  };

  it('stops growing the frame of a page that outgrows every frame once it covers what is pictured', () => {
    vi.useFakeTimers();
    preview();

    answer((frame) => frame + 41, 100);
    const stopped = frameHeight();
    answer((frame) => frame + 41, 10);

    expect(frameHeight()).toBe(stopped);
    expect(parseFloat(stopped)).toBeGreaterThanOrEqual(2400);
    expect(parseFloat(stopped)).toBeLessThan(2500);
    expect(Number(drawnHeight())).toBeGreaterThan(2400);
  });

  it('follows a page whose growth with the frame has a ceiling up to its whole height', () => {
    vi.useFakeTimers();
    preview();

    answer((frame) => Math.min(frame, 640) + 48, 20);

    expect(frameHeight()).toBe('690px');
    expect(drawnHeight()).toBe('690');
  });

  it('gives a tall page its whole frame at once, and takes a shorter one back', () => {
    preview();

    report(5000);
    expect(frameHeight()).toBe('5002px');

    report(300);
    expect(frameHeight()).toBe('302px');
  });

  it('marks the latest height the page reports and how often it changed, a repeat not counted', () => {
    preview();

    report(412.2);
    report(413);
    report(640);
    report(640);

    expect(document.documentElement.dataset.previewReported).toBe('642');
    expect(
      container.querySelector<HTMLElement>('[data-slot="artifact-preview"]')
        ?.style.height,
    ).toBe('642px');
    expect(document.documentElement.dataset.previewChanges).toBe('1');
    expect(document.documentElement.dataset.previewHeight).toBeUndefined();
  });
});
