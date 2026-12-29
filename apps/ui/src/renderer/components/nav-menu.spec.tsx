// @vitest-environment jsdom
import { act, useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { NavMenu } from './nav-menu';
import type { AppView, NavCounts } from './nav-rail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

function menu(start: AppView, counts: NavCounts = {}): HTMLDivElement {
  function Host(): React.JSX.Element {
    const [view, setView] = useState(start);
    return <NavMenu view={view} onNavigate={setView} counts={counts} />;
  }
  const { root, container } = openRoot();
  act(() => root.render(<Host />));
  return container;
}

const row = (el: HTMLElement, view: AppView): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>(`[data-nav="${view}"]`)!;

const fold = (el: HTMLElement, view: AppView): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>(`[data-nav-fold="${view}"]`)!;

/** The rows in sight and in reach, in their order. */
const rows = (el: HTMLElement): (string | undefined)[] =>
  [...el.querySelectorAll<HTMLElement>('[data-nav]')]
    .filter((button) => button.closest('[inert]') === null)
    .map((button) => button.dataset.nav);

const current = (el: HTMLElement): (string | undefined)[] =>
  [...el.querySelectorAll<HTMLElement>('[aria-current="page"]')].map(
    (button) => button.dataset.nav,
  );

const count = (el: HTMLElement, view: AppView): string | undefined =>
  row(el, view).querySelector('[data-slot="count-badge"]')?.textContent;

const press = (key: string): void =>
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });

describe('NavMenu', () => {
  beforeEach(() => localStorage.clear());

  it('opens every page of Tasks and Agents from its own row, the section’s first page from the section’s', () => {
    const el = menu('chats');

    expect(rows(el)).toEqual([
      'chats',
      'tasks',
      'initiatives',
      'scheduled',
      'projects',
      'agents',
      'teams',
      'knowledge',
      'mcp',
      'settings',
    ]);
    for (const view of rows(el) as AppView[]) {
      act(() => row(el, view).click());
      expect(current(el)).toEqual([view]);
    }
  });

  it('folds a section by its chevron without leaving the page on show, and keeps that page’s row', () => {
    const el = menu('knowledge');

    act(() => fold(el, 'agents').click());

    expect(fold(el, 'agents').getAttribute('aria-expanded')).toBe('false');
    expect(current(el)).toEqual(['knowledge']);
    expect(rows(el)).toEqual([
      'chats',
      'tasks',
      'initiatives',
      'scheduled',
      'projects',
      'agents',
      'knowledge',
      'settings',
    ]);
  });

  it('folds and opens a section with the arrow keys, and ← on a page goes to its section', () => {
    const el = menu('chats');
    const open = (): string | null =>
      fold(el, 'agents').getAttribute('aria-expanded');

    act(() => row(el, 'teams').focus());
    press('ArrowLeft');
    expect(document.activeElement).toBe(row(el, 'agents'));
    expect(open()).toBe('true');

    press('ArrowLeft');
    expect(open()).toBe('false');
    press('ArrowRight');
    expect(open()).toBe('true');
    act(() => fold(el, 'agents').focus());
    press('ArrowLeft');
    expect(open()).toBe('false');
    expect(document.activeElement).toBe(fold(el, 'agents'));
    expect(current(el)).toEqual(['chats']);
  });

  it('says each count once: on the page’s row, and on a folded section what its hidden pages hold', () => {
    const el = menu('knowledge', { knowledge: 4, mcp: 120, scheduled: 2 });

    expect(count(el, 'agents')).toBeUndefined();
    expect(count(el, 'knowledge')).toBe('4');
    expect(count(el, 'mcp')).toBe('99+');

    act(() => fold(el, 'agents').click());
    expect(count(el, 'agents')).toBe('99+');
    expect(row(el, 'agents').getAttribute('aria-label')).toBe(
      'Agents, 120 waiting',
    );
    expect(count(el, 'knowledge')).toBe('4');

    act(() => row(el, 'chats').click());
    expect(row(el, 'agents').getAttribute('aria-label')).toBe(
      'Agents, 124 waiting',
    );
  });

  it('gives Settings a row alone at the foot, with no pages to open', () => {
    const el = menu('settings');

    expect(fold(el, 'settings')).toBeNull();
    expect(rows(el).at(-1)).toBe('settings');
  });
});
