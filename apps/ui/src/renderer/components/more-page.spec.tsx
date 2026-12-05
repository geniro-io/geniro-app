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
    details?: Partial<Record<AppView, string>>;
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
        details={options.details}
      />,
    );
  });
  return container;
}

const rows = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll<HTMLButtonElement>('nav[aria-label="More"] button'),
];

describe('MorePage', () => {
  it('lists Scheduled, Projects, Knowledge, Stats and Settings in order, one row each', () => {
    expect(rows(render()).map((row) => row.getAttribute('aria-label'))).toEqual(
      ['Scheduled', 'Projects', 'Knowledge', 'Stats', 'Settings'],
    );
  });

  it('tags the Projects row for the practice tour', () => {
    const projects = rows(render()).find(
      (row) => row.getAttribute('aria-label') === 'Projects',
    );

    expect(projects?.getAttribute('data-tour')).toBe('nav-projects');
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
      ['scheduled'],
      ['projects'],
      ['knowledge'],
      ['stats'],
      ['settings'],
    ]);
  });

  it('announces a row’s count and what it is made of, and draws the count on that row', () => {
    const el = render({
      counts: { projects: 2, settings: 4 },
      details: { settings: '1 account needs sign-in' },
    });
    const projects = rows(el).find(
      (row) => row.getAttribute('aria-label') === 'Projects, 2 waiting',
    );
    const settings = rows(el).find(
      (row) =>
        row.getAttribute('aria-label') ===
        'Settings, 4 waiting: 1 account needs sign-in',
    );

    expect(
      projects?.querySelector('[data-slot="nav-count"]')?.textContent,
    ).toBe('2');
    expect(
      settings?.querySelector('[data-slot="nav-count"]')?.textContent,
    ).toBe('4');
  });

  it('draws no count on a row that has none', () => {
    expect(render().querySelector('[data-slot="nav-count"]')).toBeNull();
  });
});
