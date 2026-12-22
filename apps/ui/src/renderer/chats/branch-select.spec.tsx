// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import type { GitInfo } from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import { BranchSelect, BranchValueSelect } from './branch-select';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(info: GitInfo): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <BranchSelect info={info} switching={false} onSwitch={vi.fn()} />,
    );
  });
  return container;
}

const openRoot = mountRoots();

const REPO: GitInfo = {
  isRepo: true,
  branch: 'develop',
  branches: ['develop', 'main'],
  dirty: false,
  worktrees: [],
  worktreeOf: null,
};

const classes = (el: Element): string[] =>
  (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);

describe('BranchSelect', () => {
  it('renders nothing for a folder that is not a repository', () => {
    const el = render({ ...REPO, isRepo: false, branch: null, branches: [] });

    expect(el.querySelector('[data-menu-trigger]')).toBeNull();
  });

  it('lists the main branches first, under their own label', () => {
    // REPORTED: a long list of feature branches with `main` and `dev` lost
    // somewhere in git's alphabetical order.
    const el = render({
      ...REPO,
      branch: 'feat/a',
      branches: ['feat/a', 'dev', 'fix/b', 'main'],
    });
    const trigger = el.querySelector<HTMLElement>('[data-menu-trigger]')!;
    act(() => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const rows = [...el.querySelectorAll<HTMLElement>('[role="option"]')].map(
      (row) => row.textContent?.trim(),
    );
    expect(rows).toEqual(['main', 'dev', 'feat/a', 'fix/b']);
    expect(el.textContent).toContain('Main branches');
  });
});

describe('BranchValueSelect', () => {
  /** Render the VALUE chip (records a name; never switches the checkout). */
  function renderValue(
    info: GitInfo,
    value: string | null,
  ): { el: HTMLDivElement; onChange: ReturnType<typeof vi.fn> } {
    ({ root, container } = openRoot());
    const onChange = vi.fn();
    act(() => {
      root!.render(
        <BranchValueSelect info={info} value={value} onChange={onChange} />,
      );
    });
    return { el: container, onChange };
  }

  function openMenu(el: HTMLDivElement): HTMLElement[] {
    const trigger = el.querySelector<HTMLElement>('[data-menu-trigger]')!;
    act(() => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    return [...el.querySelectorAll<HTMLElement>('[role="option"]')];
  }

  it('emits null for "whatever is checked out", never the empty sentinel', () => {
    // The sentinel exists only because `Select` cannot emit null. If it leaks
    // out, a saved configuration stores `branch: ''` — which the IPC refname
    // schema rejects, throwing away the ENTIRE settings patch, so the user's
    // save is silently lost.
    const { el, onChange } = renderValue(REPO, 'main');
    const row = openMenu(el).find((o) =>
      o.textContent?.includes('Whatever is checked out'),
    )!;
    act(() => {
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith(null);
    expect(onChange).not.toHaveBeenCalledWith('');
  });

  it('renders nothing for a folder that is not a repository', () => {
    const { el } = renderValue(
      {
        isRepo: false,
        branch: null,
        branches: [],
        dirty: false,
        worktrees: [],
        worktreeOf: null,
      },
      null,
    );

    expect(el.querySelector('[data-menu-trigger]')).toBeNull();
  });
});
