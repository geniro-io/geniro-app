// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MorePage } from './more-page';
import type { AppView } from './nav-rail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function render(
  options: {
    onNavigate?: (view: AppView) => void;
    counts?: Partial<Record<AppView, number>>;
    warnings?: Partial<Record<AppView, string>>;
  } = {},
): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <MorePage
        onNavigate={options.onNavigate ?? (() => undefined)}
        counts={options.counts}
        warnings={options.warnings}
      />,
    );
  });
  return container;
}

const rows = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll<HTMLButtonElement>('nav[aria-label="More"] button'),
];

describe('MorePage', () => {
  it('lists Projects, Knowledge, Stats and Settings in order, one row each', () => {
    expect(rows(render()).map((row) => row.getAttribute('aria-label'))).toEqual(
      ['Projects', 'Knowledge', 'Stats', 'Settings'],
    );
  });

  it('opens the view each row names', () => {
    const onNavigate = vi.fn();
    const el = render({ onNavigate });

    for (const row of rows(el)) {
      act(() => {
        row.click();
      });
    }

    expect(onNavigate.mock.calls).toEqual([
      ['projects'],
      ['knowledge'],
      ['stats'],
      ['settings'],
    ]);
  });

  it('announces a row’s count and warning, and draws them on that row', () => {
    const el = render({
      counts: { projects: 2 },
      warnings: { settings: 'needs sign-in' },
    });
    const projects = rows(el).find(
      (row) => row.getAttribute('aria-label') === 'Projects, 2 waiting',
    );
    const settings = rows(el).find(
      (row) => row.getAttribute('aria-label') === 'Settings, needs sign-in',
    );

    expect(
      projects?.querySelector('[data-slot="nav-count"]')?.textContent,
    ).toBe('2');
    expect(settings?.querySelector('[data-slot="nav-warning"]')).not.toBeNull();
    expect(
      rows(el).filter((row) => row.querySelector('[data-slot="nav-count"]')),
    ).toHaveLength(1);
  });

  it('draws no count or warning on a row that has none', () => {
    const el = render();

    expect(el.querySelector('[data-slot="nav-count"]')).toBeNull();
    expect(el.querySelector('[data-slot="nav-warning"]')).toBeNull();
  });
});
