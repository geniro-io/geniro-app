// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { contrast, rgbOf, THEMES } from '../__tests__/theme-contrast';
import { PluginPressStatus, type PressStatus } from './plugin-press-status';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const FAILED: PressStatus = {
  key: 'deploy',
  state: 'failed',
  text: 'Deploy: Failed just now · exit 1 — no space left',
};
const DONE: PressStatus = {
  key: 'check',
  state: 'completed',
  text: 'Check: Done · just now',
};

class FiringResizeObserver {
  constructor(readonly report: () => void) {}

  observe(): void {
    this.report();
  }

  disconnect(): void {}
}

const openRoot = mountRoots();
let root: Root;
let container: HTMLDivElement;

const render = (...statuses: PressStatus[]): void =>
  act(() => root.render(<PluginPressStatus statuses={statuses} />));

const trigger = (): HTMLButtonElement | null =>
  container.querySelector('button');

/** The theme tokens a text's own `text-*` colours name, inherited ones included. */
function colourTokens(element: Element): string[] {
  for (
    let node: Element | null = element;
    node !== null;
    node = node.parentElement
  ) {
    const tokens = [...node.classList]
      .map((name) => /^text-([a-z-]+)$/.exec(name)?.[1])
      .filter(
        (name): name is string =>
          name !== undefined && !['xs', 'sm', 'left'].includes(name),
      );
    if (tokens.length > 0) {
      return tokens.map((name) => `--${name}`);
    }
  }
  throw new Error('no colour of its own');
}

beforeEach(() => {
  ({ root, container } = openRoot());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PluginPressStatus', () => {
  it('takes Details away with the cut text it was for, never leaving one that opens nothing', () => {
    vi.stubGlobal('ResizeObserver', FiringResizeObserver);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(120);
    render(FAILED);
    expect(trigger()?.textContent).toBe('Details');

    render();

    expect(trigger()).toBeNull();
  });

  it('keeps its phone press inside its own row, off the button drawn right above it', () => {
    render(FAILED, DONE);
    const row = container.querySelector('[data-slot="plugin-press-status"]')!;

    expect([...row.classList]).toContain('max-sm:h-touch');
    expect([...trigger()!.classList]).toEqual(
      expect.arrayContaining(['h-full', 'max-sm:min-w-touch']),
    );
    expect(trigger()!.className).not.toContain('after:');
  });

  it.each(THEMES)(
    '%s: every outcome reads at 4.5:1 or more, on the panel and in the row',
    (theme) => {
      render(FAILED, DONE);
      act(() => trigger()!.click());
      const panel = [...container.querySelectorAll('p')];
      expect(panel.map((text) => text.textContent)).toEqual([
        FAILED.text,
        DONE.text,
      ]);
      const row = container.querySelector(
        '[data-slot="plugin-press-status"] > span',
      )!;

      for (const [texts, grounds] of [
        [panel, ['--accent']],
        [
          [row, trigger()!],
          ['--background', '--sidebar'],
        ],
      ] as const) {
        for (const text of texts) {
          for (const token of colourTokens(text)) {
            for (const ground of grounds) {
              expect(
                contrast(rgbOf(theme, token), rgbOf(theme, ground)),
                `${token} on ${ground}`,
              ).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      }
    },
  );
});
