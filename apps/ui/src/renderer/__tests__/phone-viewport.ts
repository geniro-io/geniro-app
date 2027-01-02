import { vi } from 'vitest';

/** Draw at a phone's width: every media query the renderer asks matches. Undo with `vi.unstubAllGlobals()`. */
export function stubPhoneViewport(): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
}

/** Makes every media query match: a phone, for `useNarrowViewport`. */
export function stubPhoneViewportWithListeners(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}
