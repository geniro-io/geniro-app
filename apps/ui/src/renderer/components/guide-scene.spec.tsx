// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { type Guide, GuideScene, GuideSpot, GuideTyped } from './guide-scene';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const GUIDE: Guide = {
  screens: {
    one: (
      <GuideSpot name="field">
        <GuideTyped>words</GuideTyped>
      </GuideSpot>
    ),
    two: <GuideSpot name="ok">OK</GuideSpot>,
  },
  steps: [
    { screen: 'one', spot: 'field', caption: 'Type it', act: 'type' },
    { screen: 'two', spot: 'ok', caption: 'Press OK' },
  ],
};

const openRoot = mountRoots();
const shown = (): string => document.body.textContent ?? '';
const button = (name: string): HTMLButtonElement | null =>
  document.body.querySelector(`button[aria-label="${name}"]`);
const after = (ms: number): void => {
  act(() => void vi.advanceTimersByTime(ms));
};

function mount(): (cue: string | null) => void {
  const { root } = openRoot();
  return (cue) =>
    act(() =>
      root.render(<GuideScene guide={GUIDE} label="How to" cue={cue} />),
    );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('a guide’s scene', () => {
  it('stands at its first step until it is its turn, then plays to the end once', () => {
    const render = mount();
    render(null);
    after(10_000);
    expect(shown()).toContain('1/2Type it');

    render('now');
    after(2_500);
    expect(shown()).toContain('2/2Press OK');
    after(60_000);
    expect(shown()).toContain('2/2Press OK');
  });

  it('stops playing once the reader steps by hand', () => {
    mount()('now');
    act(() => button('Next picture')!.click());
    act(() => button('Previous picture')!.click());
    after(10_000);
    expect(shown()).toContain('1/2Type it');
    expect(button('Previous picture')!.disabled).toBe(true);
  });

  it('plays nothing where the system asks for less motion, and still steps', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    mount()('now');
    after(10_000);
    expect(shown()).toContain('1/2Type it');
    expect(button('Replay')).toBeNull();
    act(() => button('Next picture')!.click());
    expect(shown()).toContain('2/2Press OK');
  });
});
