// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { shrinkPageForKeyboard } from './keyboard-shrinks-page';

const BASE = 'width=device-width, initial-scale=1.0';

describe('shrinkPageForKeyboard', () => {
  let viewport: HTMLMetaElement;

  beforeEach(() => {
    viewport = document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = BASE;
    document.head.appendChild(viewport);
  });

  afterEach(() => {
    viewport.remove();
    vi.unstubAllGlobals();
  });

  const onBrowser = (ios: boolean): void => {
    vi.stubGlobal('CSS', {
      supports: (property: string) =>
        ios && property === '-webkit-touch-callout',
    });
    shrinkPageForKeyboard();
  };

  it('asks Android to shrink the page, so the composer rides the keyboard', () => {
    onBrowser(false);

    expect(viewport.content).toBe(
      `${BASE}, interactive-widget=resizes-content`,
    );
  });

  it('leaves iOS to lay its keyboard over the page', () => {
    onBrowser(true);

    expect(viewport.content).toBe(BASE);
  });
});
