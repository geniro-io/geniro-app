// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { type QuickFilter, QuickFilters } from './quick-filters';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

type Filter = 'all' | 'needs' | 'working' | 'done';

const FILTERS: QuickFilter<Filter>[] = [
  { id: 'all', label: 'All', count: 24 },
  { id: 'needs', label: 'Needs you', count: 3, attention: true },
  { id: 'working', label: 'Working', count: 2 },
  { id: 'done', label: 'Done' },
];

function buttonNamed(el: ParentNode, label: string): HTMLButtonElement {
  const button = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) => candidate.textContent?.startsWith(label),
  );
  if (button === undefined) {
    throw new Error(`no filter named ${label}`);
  }
  return button;
}

describe('QuickFilters', () => {
  it('marks only the selected filter as pressed', () => {
    const el = render(
      <QuickFilters
        label="Chats filter"
        filters={FILTERS}
        value="working"
        onSelect={() => {}}
      />,
    );

    const pressed = [...el.querySelectorAll('[aria-pressed="true"]')].map(
      (button) => button.textContent,
    );
    expect(pressed).toEqual(['Working2']);
  });

  it('draws an attention count in the attention colour and a plain one in the hint colour', () => {
    const el = render(
      <QuickFilters
        label="Chats filter"
        filters={FILTERS}
        value="all"
        onSelect={() => {}}
      />,
    );

    const needsCount = buttonNamed(el, 'Needs you').querySelector(
      '[data-slot="quick-filter-count"]',
    );
    const workingCount = buttonNamed(el, 'Working').querySelector(
      '[data-slot="quick-filter-count"]',
    );
    expect(needsCount?.classList.contains('text-attention')).toBe(true);
    expect(workingCount?.classList.contains('text-hint')).toBe(true);
    expect(workingCount?.classList.contains('text-attention')).toBe(false);
  });

  it('draws a zero attention count in the hint colour', () => {
    const el = render(
      <QuickFilters
        label="Chats filter"
        filters={[
          { id: 'needs', label: 'Needs you', count: 0, attention: true },
        ]}
        value="needs"
        onSelect={() => {}}
      />,
    );

    const count = buttonNamed(el, 'Needs you').querySelector(
      '[data-slot="quick-filter-count"]',
    );
    expect(count?.classList.contains('text-hint')).toBe(true);
    expect(count?.classList.contains('text-attention')).toBe(false);
  });
});
