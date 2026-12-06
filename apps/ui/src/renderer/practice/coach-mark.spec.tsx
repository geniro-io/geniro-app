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

function rectAt(top: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    left: 0,
    right: 200,
    width: 200,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  };
}

async function mount(onStop: () => void): Promise<void> {
  await act(async () => {
    root.render(
      <CoachMark
        step="pin"
        context={{
          runId: 'r1',
          title: 'Fix the login bug',
          projectName: null,
          runsAsTeam: false,
          teamName: null,
        }}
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

  it('names the step and its number above the text', async () => {
    await mount(vi.fn());

    expect(
      container.querySelector('[data-slot="practice-coach-heading"]')
        ?.textContent,
    ).toBe('1 of 7 · Pin a thread');
  });

  it('keeps the bubble out of the practice column when its target sits beside it', async () => {
    vi.stubGlobal('innerWidth', 1440);
    vi.stubGlobal('innerHeight', 900);
    const row = document.createElement('div');
    row.setAttribute('data-practice-run', 'r1');
    row.scrollIntoView = vi.fn();
    row.checkVisibility = () => true;
    row.getBoundingClientRect = () => ({
      ...rectAt(100, 30),
      left: 1000,
      right: 1120,
      width: 120,
      x: 1000,
    });
    const column = document.createElement('aside');
    column.setAttribute('data-slot', 'practice-panel');
    column.getBoundingClientRect = () => ({
      ...rectAt(0, 900),
      left: 1144,
      right: 1440,
      width: 296,
      x: 1144,
    });
    document.body.append(row, column);
    try {
      await mount(vi.fn());

      const bubble = container.querySelector<HTMLElement>(
        '[data-slot="practice-coach-bubble"]',
      )!;
      const left = Number.parseFloat(bubble.style.left);
      const width = Number.parseFloat(bubble.style.width);
      expect(left + width).toBeLessThanOrEqual(1144);
    } finally {
      row.remove();
      column.remove();
    }
  });

  it('puts the bubble left of a menu row that has no room beside it before the practice column', async () => {
    vi.stubGlobal('innerWidth', 1440);
    vi.stubGlobal('innerHeight', 900);
    const panel = document.createElement('div');
    panel.setAttribute('data-slot', 'menu-panel');
    panel.getBoundingClientRect = () => ({
      ...rectAt(255, 66),
      left: 781,
      right: 1106,
      width: 325,
      x: 781,
    });
    const option = document.createElement('button');
    option.setAttribute('role', 'option');
    option.innerHTML =
      '<span data-slot="menu-item-label">Plan, build, review (sample)</span>';
    option.checkVisibility = () => true;
    option.getBoundingClientRect = () => ({
      ...rectAt(286, 30),
      left: 786,
      right: 1101,
      width: 315,
      x: 786,
    });
    panel.append(option);
    const column = document.createElement('aside');
    column.setAttribute('data-slot', 'practice-panel');
    column.getBoundingClientRect = () => ({
      ...rectAt(0, 900),
      left: 1144,
      right: 1440,
      width: 296,
      x: 1144,
    });
    document.body.append(panel, column);
    try {
      await act(async () => {
        root.render(
          <CoachMark
            step="team"
            context={{
              runId: null,
              title: null,
              projectName: 'Shop website (sample)',
              runsAsTeam: false,
              teamName: 'Plan, build, review (sample)',
            }}
            onStop={vi.fn()}
          />,
        );
      });

      const bubble = container.querySelector<HTMLElement>(
        '[data-slot="practice-coach-bubble"]',
      )!;
      expect(bubble.dataset.side).toBe('left');
      const left = Number.parseFloat(bubble.style.left);
      const width = Number.parseFloat(bubble.style.width);
      expect(left + width).toBeLessThanOrEqual(782);
    } finally {
      panel.remove();
      column.remove();
    }
  });

  it('keeps the bubble above the practice phone bar', async () => {
    const row = document.createElement('div');
    row.setAttribute('data-practice-run', 'r1');
    row.scrollIntoView = vi.fn();
    row.checkVisibility = () => true;
    row.getBoundingClientRect = () => rectAt(650, 30);
    const bar = document.createElement('div');
    bar.setAttribute('data-slot', 'practice-phone-bar');
    bar.getBoundingClientRect = () => rectAt(700, 52);
    document.body.append(row, bar);
    const height = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockReturnValue(60);
    try {
      await mount(vi.fn());

      const bubble = container.querySelector<HTMLElement>(
        '[data-slot="practice-coach-bubble"]',
      )!;
      expect(bubble.dataset.side).toBe('above');
      expect(Number.parseFloat(bubble.style.top) + 60).toBeLessThanOrEqual(692);
    } finally {
      height.mockRestore();
      row.remove();
      bar.remove();
    }
  });
});
