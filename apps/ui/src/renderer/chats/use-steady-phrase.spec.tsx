// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PHRASE_HOLD_MS,
  PHRASE_MIN_MS,
  PHRASE_SHOW_AFTER_MS,
  useSteadyPhrase,
} from './use-steady-phrase';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let shown: string | null = null;

function Probe({ phrase }: { phrase: string | null }): null {
  shown = useSteadyPhrase(phrase);
  return null;
}

function draw(phrase: string | null): void {
  act(() => root.render(<Probe phrase={phrase} />));
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('useSteadyPhrase', () => {
  it('never flashes in a tool that returns at once', () => {
    draw(null);
    draw('running Bash');
    wait(PHRASE_SHOW_AFTER_MS - 100);
    draw(null);
    wait(PHRASE_HOLD_MS + 100);
    expect(shown).toBeNull();
  });

  it('keeps one steady line through a run of short commands', () => {
    draw(null);
    draw('running Bash');
    wait(PHRASE_SHOW_AFTER_MS + 10);
    expect(shown).toBe('running Bash');
    for (let step = 0; step < 5; step += 1) {
      draw(null);
      wait(300);
      expect(shown).toBe('running Bash');
      draw('running Bash');
      wait(300);
      expect(shown).toBe('running Bash');
    }
  });

  it('lets the line go once nothing has been named for a while', () => {
    draw('running Bash');
    draw(null);
    wait(PHRASE_HOLD_MS + 10);
    expect(shown).toBeNull();
  });

  it('holds a phrase a moment before the next replaces it', () => {
    draw('running Bash');
    draw('running Read');
    expect(shown).toBe('running Bash');
    wait(PHRASE_MIN_MS + 10);
    expect(shown).toBe('running Read');
  });
});
