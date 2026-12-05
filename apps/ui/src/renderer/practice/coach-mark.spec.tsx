// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CoachMark } from './coach-mark';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function mount(onStop: () => void): Promise<void> {
  await act(async () => {
    root.render(
      <CoachMark
        step="pin"
        runId="r1"
        title="Fix the login bug"
        onStop={onStop}
      />,
    );
  });
}

describe('CoachMark', () => {
  it('asks to find the thread when it is not on screen', async () => {
    await mount(vi.fn());

    expect(
      container.querySelector('[data-slot="practice-coach-bubble"]')
        ?.textContent,
    ).toContain('Open Chats and find “Fix the login bug” in the list.');
  });

  it('ends on Escape', async () => {
    const onStop = vi.fn();
    await mount(onStop);

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });

    expect(onStop).toHaveBeenCalledOnce();
  });

  it('ends on Stop', async () => {
    const onStop = vi.fn();
    await mount(onStop);

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="practice-coach-bubble"] button',
        )
        ?.click();
    });

    expect(onStop).toHaveBeenCalledOnce();
  });
});
