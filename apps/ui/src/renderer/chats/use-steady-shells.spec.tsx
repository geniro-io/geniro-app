// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ShellRun } from './shell-activity';
import {
  SHELLS_LINGER_MS,
  SHORT_COMMAND_MS,
  useSteadyShells,
} from './use-steady-shells';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function shell(id: string, background = false): ShellRun {
  return {
    id,
    command: `run ${id}`,
    description: null,
    background,
    handle: null,
    status: 'running',
    exitCode: null,
    startedAt: '2026-12-08T10:00:00.000Z',
    launchSeq: 1,
    trackedSeq: null,
    agentId: null,
    callId: null,
  };
}

let container: HTMLDivElement;
let root: Root;
let shown: readonly ShellRun[] = [];

function Probe({ shells }: { shells: readonly ShellRun[] }): null {
  shown = useSteadyShells(shells);
  return null;
}

function draw(shells: readonly ShellRun[]): void {
  act(() => root.render(<Probe shells={shells} />));
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('useSteadyShells', () => {
  it('shows at once the commands the thread’s reads find as it opens', () => {
    draw([]);
    wait(500);
    draw([shell('a')]);
    expect(shown.map((s) => s.id)).toEqual(['a']);
  });

  it('never shows a foreground command that ends before it has run a moment', () => {
    draw([]);
    wait(3000);
    draw([shell('a')]);
    expect(shown).toEqual([]);
    wait(SHORT_COMMAND_MS - 100);
    draw([]);
    expect(shown).toEqual([]);
  });

  it('shows a foreground command once it has run a moment, by itself', () => {
    draw([]);
    wait(3000);
    draw([shell('a')]);
    expect(shown).toEqual([]);
    wait(SHORT_COMMAND_MS + 10);
    expect(shown.map((s) => s.id)).toEqual(['a']);
  });

  it('shows a background command at once', () => {
    draw([shell('b', true)]);
    expect(shown.map((s) => s.id)).toEqual(['b']);
  });

  it('keeps the last commands a moment after they end, then lets them go', () => {
    draw([]);
    wait(3000);
    draw([shell('a')]);
    wait(SHORT_COMMAND_MS + 10);
    draw([]);
    expect(shown.map((s) => s.id)).toEqual(['a']);
    wait(SHELLS_LINGER_MS + 10);
    expect(shown).toEqual([]);
  });
});
