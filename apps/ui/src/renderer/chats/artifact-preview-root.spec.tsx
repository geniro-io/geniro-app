// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ArtifactPreviewRoot } from './artifact-preview-root';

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

  it('marks the latest height the page reports and how often it changed, a repeat not counted', () => {
    act(() => {
      root.render(
        <ArtifactPreviewRoot
          src="http://127.0.0.1:47615/v1/artifacts/preview/x?key=y"
          theme="light"
        />,
      );
    });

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
