// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import type { GitInfo } from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import { BranchValueSelect } from './branch-select';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

const REPO: GitInfo = {
  isRepo: true,
  branch: 'develop',
  branches: ['develop', 'main'],
  dirty: false,
  worktrees: [],
  worktreeOf: null,
};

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
