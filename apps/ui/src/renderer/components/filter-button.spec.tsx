// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { FilterButton } from './filter-button';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();
let root: Root | null = null;

afterEach(() => {
  document.body.innerHTML = '';
});

const draw = (narrowed: boolean, words: string | null): HTMLElement => {
  ({ root } = openRoot());
  act(() =>
    root?.render(
      <FilterButton label="Filter" words={words} narrowed={narrowed} />,
    ),
  );
  return document.querySelector<HTMLElement>('[data-slot="filter-button"]')!;
};

it('marks a filter that hides something with a dot, and none without one', () => {
  expect(
    draw(true, 'acme-web').querySelector('[data-slot="filter-dot"]'),
  ).not.toBeNull();

  document.body.innerHTML = '';
  expect(
    draw(false, 'All projects').querySelector('[data-slot="filter-dot"]'),
  ).toBeNull();
});

it('says what it shows, with the words on screen or without them', () => {
  expect(draw(false, 'All projects').getAttribute('aria-label')).toBe(
    'Filter: All projects',
  );

  document.body.innerHTML = '';
  expect(draw(true, null).getAttribute('aria-label')).toBe('Filter');
});
